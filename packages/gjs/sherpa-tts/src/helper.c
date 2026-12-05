// SPDX-License-Identifier: GPL-3.0-or-later
//
// gjsify-sherpa-tts — a text-to-speech helper process.
//
// It links libespeak-ng (GPL-3.0-or-later) to turn text into IPA phonemes and the
// sherpa-onnx C API (Apache-2.0) to run a Piper/VITS voice over them. That linkage is
// the reason this is a SEPARATE EXECUTABLE: nothing permissively licensed in gjsify
// links this code, it only talks to it over stdin/stdout.
//
// Protocol (one JSON object per line):
//
//   stdout  {"event":"ready","rate":22050,"voice":"de","sid_count":1}
//   stdin   {"id":1,"text":"Hallo Welt.","out":"/tmp/x","sid":0,"speed":1.0}
//   stdout  {"id":1,"event":"sentence","index":0,"file":"/tmp/x-0.wav","samples":31000,"rate":22050,"ms":210}
//   stdout  {"id":1,"event":"done","sentences":1,"samples":31000,"rate":22050,"ms":212}
//   stdout  {"id":1,"event":"error","message":"..."}          (instead of done)
//   stdin   {"cmd":"quit"}   — or EOF
//
// `out` is a path PREFIX: sentence N becomes the complete WAV `<out>-<N>.wav` (mono,
// 16-bit PCM), written before its `sentence` event, so a consumer can start playing at
// the first event while later sentences are still being synthesised. Audio never goes to
// a sound device and never to stdout.
//
// Phonemisation follows piper-phonemize (MIT): espeak IPA per clause, NFD, language
// flags dropped, clause terminators re-added as punctuation. sherpa-onnx 2.x no
// longer links espeak-ng, hence this file does it.

#include <espeak-ng/speak_lib.h>
#include <sherpa-onnx/c-api/c-api.h>

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#define CLAUSE_INTONATION_FULL_STOP 0x00000000
#define CLAUSE_INTONATION_COMMA 0x00001000
#define CLAUSE_INTONATION_QUESTION 0x00002000
#define CLAUSE_INTONATION_EXCLAMATION 0x00003000
#define CLAUSE_TYPE_CLAUSE 0x00040000
#define CLAUSE_TYPE_SENTENCE 0x00080000
#define CLAUSE_PERIOD (40 | CLAUSE_INTONATION_FULL_STOP | CLAUSE_TYPE_SENTENCE)
#define CLAUSE_COMMA (20 | CLAUSE_INTONATION_COMMA | CLAUSE_TYPE_CLAUSE)
#define CLAUSE_QUESTION (40 | CLAUSE_INTONATION_QUESTION | CLAUSE_TYPE_SENTENCE)
#define CLAUSE_EXCLAMATION (45 | CLAUSE_INTONATION_EXCLAMATION | CLAUSE_TYPE_SENTENCE)
#define CLAUSE_COLON (30 | CLAUSE_INTONATION_FULL_STOP | CLAUSE_TYPE_CLAUSE)
#define CLAUSE_SEMICOLON (30 | CLAUSE_INTONATION_COMMA | CLAUSE_TYPE_CLAUSE)

// ── growable buffers ─────────────────────────────────────────────────────────

typedef struct {
    int32_t *v;
    size_t n, cap;
} Cps;

static void cps_push(Cps *c, int32_t cp) {
    if (c->n == c->cap) {
        c->cap = c->cap ? c->cap * 2 : 256;
        c->v = realloc(c->v, c->cap * sizeof *c->v);
        if (!c->v) abort();
    }
    c->v[c->n++] = cp;
}

// ── UTF-8 ────────────────────────────────────────────────────────────────────

static int utf8_next(const char **p) {
    const unsigned char *s = (const unsigned char *)*p;
    int cp, extra;
    if (s[0] < 0x80) { cp = s[0]; extra = 0; }
    else if ((s[0] & 0xE0) == 0xC0) { cp = s[0] & 0x1F; extra = 1; }
    else if ((s[0] & 0xF0) == 0xE0) { cp = s[0] & 0x0F; extra = 2; }
    else if ((s[0] & 0xF8) == 0xF0) { cp = s[0] & 0x07; extra = 3; }
    else { *p += 1; return 0xFFFD; }
    for (int i = 1; i <= extra; i++) {
        if ((s[i] & 0xC0) != 0x80) { *p += i; return 0xFFFD; }
        cp = (cp << 6) | (s[i] & 0x3F);
    }
    *p += extra + 1;
    return cp;
}

static char *utf8_put(char *o, uint32_t cp) {
    if (cp < 0x80) *o++ = (char)cp;
    else if (cp < 0x800) { *o++ = 0xC0 | (cp >> 6); *o++ = 0x80 | (cp & 0x3F); }
    else if (cp < 0x10000) { *o++ = 0xE0 | (cp >> 12); *o++ = 0x80 | ((cp >> 6) & 0x3F); *o++ = 0x80 | (cp & 0x3F); }
    else { *o++ = 0xF0 | (cp >> 18); *o++ = 0x80 | ((cp >> 12) & 0x3F); *o++ = 0x80 | ((cp >> 6) & 0x3F); *o++ = 0x80 | (cp & 0x3F); }
    return o;
}

// NFD for the precomposed letters espeak's IPA output can contain. The Piper token
// tables are NFD ("ç" -> "c" + U+0327); espeak emits almost only base IPA letters plus
// combining marks already, so this short table is the whole difference in practice.
static const struct { int32_t cp, base, mark; } NFD[] = {
    {0xE7, 'c', 0x327}, {0xE3, 'a', 0x303}, {0xF5, 'o', 0x303}, {0xF1, 'n', 0x303},
    {0xE0, 'a', 0x300}, {0xE8, 'e', 0x300}, {0xE1, 'a', 0x301}, {0xE9, 'e', 0x301},
    {0xED, 'i', 0x301}, {0xF3, 'o', 0x301}, {0xFA, 'u', 0x301}, {0xE2, 'a', 0x302},
    {0xEA, 'e', 0x302}, {0xEE, 'i', 0x302}, {0xF4, 'o', 0x302}, {0xFB, 'u', 0x302},
    {0xE4, 'a', 0x308}, {0xEB, 'e', 0x308}, {0xEF, 'i', 0x308}, {0xF6, 'o', 0x308},
    {0xFC, 'u', 0x308},
};

static void push_nfd(Cps *c, int32_t cp) {
    for (size_t i = 0; i < sizeof NFD / sizeof NFD[0]; i++) {
        if (NFD[i].cp == cp) { cps_push(c, NFD[i].base); cps_push(c, NFD[i].mark); return; }
    }
    cps_push(c, cp);
}

// ── tiny flat-JSON reader (the protocol only has flat objects) ────────────────

static const char *json_find(const char *j, const char *key) {
    char pat[64];
    snprintf(pat, sizeof pat, "\"%s\"", key);
    const char *p = strstr(j, pat);
    if (!p) return NULL;
    p += strlen(pat);
    while (*p == ' ' || *p == ':' || *p == '\t') p++;
    return p;
}

static double json_num(const char *j, const char *key, double dflt) {
    const char *p = json_find(j, key);
    return p && (*p == '-' || (*p >= '0' && *p <= '9')) ? strtod(p, NULL) : dflt;
}

static int hex4(const char *p) {
    int v = 0;
    for (int i = 0; i < 4; i++) {
        char c = p[i];
        v <<= 4;
        if (c >= '0' && c <= '9') v |= c - '0';
        else if (c >= 'a' && c <= 'f') v |= c - 'a' + 10;
        else if (c >= 'A' && c <= 'F') v |= c - 'A' + 10;
        else return -1;
    }
    return v;
}

// Returns a malloc'd, unescaped string or NULL when the key is absent / not a string.
static char *json_str(const char *j, const char *key) {
    const char *p = json_find(j, key);
    if (!p || *p != '"') return NULL;
    p++;
    char *out = malloc(strlen(p) + 1), *o = out;
    while (*p && *p != '"') {
        if (*p != '\\') { *o++ = *p++; continue; }
        p++;
        switch (*p) {
            case 'n': *o++ = '\n'; p++; break;
            case 't': *o++ = '\t'; p++; break;
            case 'r': *o++ = '\r'; p++; break;
            case 'b': *o++ = '\b'; p++; break;
            case 'f': *o++ = '\f'; p++; break;
            case 'u': {
                int hi = hex4(p + 1);
                if (hi < 0) { p++; break; }
                p += 5;
                uint32_t cp = hi;
                if (hi >= 0xD800 && hi < 0xDC00 && p[0] == '\\' && p[1] == 'u') {
                    int lo = hex4(p + 2);
                    if (lo >= 0xDC00 && lo < 0xE000) { cp = 0x10000 + ((hi - 0xD800) << 10) + (lo - 0xDC00); p += 6; }
                }
                o = utf8_put(o, cp);
                break;
            }
            case 0: break;
            default: *o++ = *p++; break;
        }
    }
    *o = 0;
    return out;
}

static void out_escaped(const char *s) {
    putchar('"');
    for (; *s; s++) {
        unsigned char c = (unsigned char)*s;
        if (c == '"' || c == '\\') { putchar('\\'); putchar(c); }
        else if (c < 0x20) printf("\\u%04x", c);
        else putchar(c);
    }
    putchar('"');
}

static void emit_error(long id, const char *msg) {
    printf("{\"id\":%ld,\"event\":\"error\",\"message\":", id);
    out_escaped(msg);
    puts("}");
    fflush(stdout);
}

static long now_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec * 1000L + t.tv_nsec / 1000000L;
}

// ── WAV ──────────────────────────────────────────────────────────────────────

static void le32(unsigned char *b, uint32_t v) { b[0] = v; b[1] = v >> 8; b[2] = v >> 16; b[3] = v >> 24; }

static void wav_header(FILE *f, uint32_t rate, uint32_t samples) {
    unsigned char h[44];
    memcpy(h, "RIFF....WAVEfmt \x10\0\0\0\x01\0\x01\0....\0\0\0\0\x02\0\x10\0data....", 44);
    le32(h + 4, 36 + samples * 2);
    le32(h + 24, rate);
    le32(h + 28, rate * 2);
    le32(h + 40, samples * 2);
    fseek(f, 0, SEEK_SET);
    fwrite(h, 1, 44, f);
}

// ── phonemisation ────────────────────────────────────────────────────────────

typedef struct {
    Cps *sentences;
    size_t n, cap;
} Sentences;

static Cps *new_sentence(Sentences *s) {
    if (s->n == s->cap) {
        s->cap = s->cap ? s->cap * 2 : 8;
        s->sentences = realloc(s->sentences, s->cap * sizeof *s->sentences);
        if (!s->sentences) abort();
    }
    Cps *c = &s->sentences[s->n++];
    memset(c, 0, sizeof *c);
    return c;
}

static void phonemize(const char *text, Sentences *out) {
    char *copy = strdup(text);
    const char *ptr = copy;
    Cps *cur = NULL;
    int term = 0;
    while (ptr != NULL) {
        const char *ph = espeak_TextToPhonemesWithTerminator((const void **)&ptr, espeakCHARS_UTF8, 0x02, &term);
        if (!cur) cur = new_sentence(out);
        int in_flag = 0;
        for (const char *p = ph ? ph : ""; *p;) {
            int cp = utf8_next(&p);
            if (in_flag) { if (cp == ')') in_flag = 0; }
            else if (cp == '(') in_flag = 1;
            else push_nfd(cur, cp);
        }
        int punct = term & 0x000FFFFF;
        if (punct == CLAUSE_PERIOD) cps_push(cur, '.');
        else if (punct == CLAUSE_QUESTION) cps_push(cur, '?');
        else if (punct == CLAUSE_EXCLAMATION) cps_push(cur, '!');
        else if (punct == CLAUSE_COMMA) { cps_push(cur, ','); cps_push(cur, ' '); }
        else if (punct == CLAUSE_COLON) { cps_push(cur, ':'); cps_push(cur, ' '); }
        else if (punct == CLAUSE_SEMICOLON) { cps_push(cur, ';'); cps_push(cur, ' '); }
        if ((term & CLAUSE_TYPE_SENTENCE) == CLAUSE_TYPE_SENTENCE) cur = NULL;
    }
    free(copy);
}

// ── main ─────────────────────────────────────────────────────────────────────

static char *slurp(const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) return NULL;
    fseek(f, 0, SEEK_END);
    long n = ftell(f);
    fseek(f, 0, SEEK_SET);
    char *b = malloc(n + 1);
    size_t got = fread(b, 1, n, f);
    b[got] = 0;
    fclose(f);
    return b;
}

static void usage(void) {
    fputs("usage: gjsify-sherpa-tts --model <model.onnx> --tokens <tokens.txt> --espeak-data <dir>\n"
          "                        [--config <model.onnx.json>] [--voice <espeak voice>] [--threads <n>]\n"
          "Reads JSON-line requests on stdin, writes JSON-line events on stdout. See helper.c.\n",
          stderr);
}

int main(int argc, char **argv) {
    const char *model = NULL, *tokens = NULL, *edata = NULL, *config = NULL, *voice = NULL;
    int threads = 2;
    for (int i = 1; i < argc; i++) {
        const char *a = argv[i];
        const char *v = i + 1 < argc ? argv[i + 1] : NULL;
        if (!strcmp(a, "--model") && v) { model = v; i++; }
        else if (!strcmp(a, "--tokens") && v) { tokens = v; i++; }
        else if (!strcmp(a, "--espeak-data") && v) { edata = v; i++; }
        else if (!strcmp(a, "--config") && v) { config = v; i++; }
        else if (!strcmp(a, "--voice") && v) { voice = v; i++; }
        else if (!strcmp(a, "--threads") && v) { threads = atoi(v); i++; }
        else { usage(); return 2; }
    }
    if (!model || !tokens || !edata) { usage(); return 2; }

    float noise_scale = 0.667f, noise_w = 0.8f, length_scale = 1.0f;
    char *cfg = config ? slurp(config) : NULL;
    char *cfg_voice = NULL;
    if (cfg) {
        noise_scale = (float)json_num(cfg, "noise_scale", noise_scale);
        noise_w = (float)json_num(cfg, "noise_w", noise_w);
        length_scale = (float)json_num(cfg, "length_scale", length_scale);
        cfg_voice = json_str(cfg, "voice");
    }
    if (!voice) voice = cfg_voice ? cfg_voice : "de";

    if (espeak_Initialize(AUDIO_OUTPUT_SYNCHRONOUS, 0, edata, espeakINITIALIZE_DONT_EXIT) < 0) {
        fprintf(stderr, "gjsify-sherpa-tts: espeak-ng cannot start with data dir %s\n", edata);
        return 3;
    }
    if (espeak_SetVoiceByName(voice) != EE_OK) {
        fprintf(stderr, "gjsify-sherpa-tts: espeak-ng has no voice \"%s\"\n", voice);
        return 3;
    }

    SherpaOnnxOfflineTtsConfig tc;
    memset(&tc, 0, sizeof tc);
    tc.model.vits.model = model;
    tc.model.vits.tokens = tokens;
    tc.model.vits.noise_scale = noise_scale;
    tc.model.vits.noise_scale_w = noise_w;
    tc.model.vits.length_scale = length_scale;
    tc.model.num_threads = threads;
    tc.model.provider = "cpu";
    tc.max_num_sentences = 1;
    const SherpaOnnxOfflineTts *tts = SherpaOnnxCreateOfflineTts(&tc);
    if (!tts) {
        fputs("gjsify-sherpa-tts: sherpa-onnx rejected the model\n", stderr);
        return 3;
    }

    int rate = SherpaOnnxOfflineTtsSampleRate(tts);
    printf("{\"event\":\"ready\",\"rate\":%d,\"voice\":", rate);
    out_escaped(voice);
    printf(",\"sid_count\":%d}\n", SherpaOnnxOfflineTtsNumSpeakers(tts));
    fflush(stdout);

    char *line = NULL;
    size_t cap = 0;
    while (getline(&line, &cap, stdin) > 0) {
        char *cmd = json_str(line, "cmd");
        if (cmd && !strcmp(cmd, "quit")) { free(cmd); break; }
        free(cmd);

        long id = (long)json_num(line, "id", 0);
        char *text = json_str(line, "text");
        char *path = json_str(line, "out");
        if (!text || !path) { emit_error(id, "request needs \"text\" and \"out\""); free(text); free(path); continue; }
        int sid = (int)json_num(line, "sid", 0);
        float speed = (float)json_num(line, "speed", 1.0);
        if (speed < 0.25f) speed = 0.25f;
        if (speed > 4.0f) speed = 4.0f;

        long t0 = now_ms();
        Sentences ss = {0};
        phonemize(text, &ss);

        uint32_t total = 0;
        size_t spoken = 0;
        int failed = 0;
        for (size_t i = 0; i < ss.n; i++) {
            Cps *c = &ss.sentences[i];
            if (c->n == 0) continue;
            int32_t len = (int32_t)c->n;
            SherpaOnnxGenerationConfig g;
            memset(&g, 0, sizeof g);
            g.silence_scale = 0.2f;
            g.speed = speed;
            g.sid = sid;
            g.phoneme_codepoints = c->v;
            g.phoneme_codepoints_lens = &len;
            g.phoneme_codepoints_num_sentences = 1;
            long s0 = now_ms();
            const SherpaOnnxGeneratedAudio *a = SherpaOnnxOfflineTtsGenerateWithConfig(tts, "", &g, NULL, NULL);
            if (!a || a->n <= 0) { failed = 1; if (a) SherpaOnnxDestroyOfflineTtsGeneratedAudio(a); break; }
            int16_t *pcm = malloc(a->n * sizeof *pcm);
            for (int32_t k = 0; k < a->n; k++) {
                float s = a->samples[k];
                s = s > 1.f ? 1.f : (s < -1.f ? -1.f : s);
                pcm[k] = (int16_t)(s * 32767.f);
            }
            char file[4096];
            snprintf(file, sizeof file, "%s-%zu.wav", path, spoken);
            FILE *wav = fopen(file, "wb");
            if (!wav) { free(pcm); SherpaOnnxDestroyOfflineTtsGeneratedAudio(a); failed = 2; break; }
            wav_header(wav, rate, a->n);
            fwrite(pcm, 2, a->n, wav);
            fclose(wav);
            total += a->n;
            printf("{\"id\":%ld,\"event\":\"sentence\",\"index\":%zu,\"file\":", id, spoken);
            out_escaped(file);
            printf(",\"samples\":%d,\"rate\":%d,\"ms\":%ld}\n", a->n, rate, now_ms() - s0);
            fflush(stdout);
            spoken++;
            free(pcm);
            SherpaOnnxDestroyOfflineTtsGeneratedAudio(a);
        }
        for (size_t i = 0; i < ss.n; i++) free(ss.sentences[i].v);
        free(ss.sentences);

        if (failed == 2) emit_error(id, "cannot write the \"out\" files");
        else if (failed) emit_error(id, "sherpa-onnx produced no audio for a sentence");
        else if (spoken == 0) emit_error(id, "the text has nothing to speak");
        else {
            printf("{\"id\":%ld,\"event\":\"done\",\"sentences\":%zu,\"samples\":%u,\"rate\":%d,\"ms\":%ld}\n",
                   id, spoken, total, rate, now_ms() - t0);
            fflush(stdout);
        }
        free(text);
        free(path);
    }
    free(line);
    SherpaOnnxDestroyOfflineTts(tts);
    espeak_Terminate();
    return 0;
}
