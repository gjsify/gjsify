/*
 * GjsifySherpa.KeywordSpotter — wake-word detection over sherpa-onnx.
 *
 * A keyword spotter is a very small streaming transducer (the 3.3 M
 * `kws-zipformer-gigaspeech` is 17 MB on disk) whose decoder is constrained to
 * a fixed set of token sequences. It answers one question — "was one of these
 * phrases just said" — and nothing about what else was said.
 *
 * THE KEYWORD SET IS TOKENS, NOT TEXT. sherpa-onnx's C API takes keywords
 * already split into the model's pieces, one per line:
 *
 *     ▁HE LL O ▁WORLD :1.5 #0.35 @HELLO WORLD
 *
 * (`:` boost, `#` threshold, `@` the name reported on a hit; all three are
 * optional.) Splitting "hello world" into those pieces needs the model's
 * sentencepiece, which sherpa-onnx only exposes through its Python CLI; the
 * TypeScript layer ships an encoder for the tokens file instead.
 *
 * CHANGING KEYWORDS means a new spotter: sherpa-onnx combines per-stream
 * keywords with the configured set rather than replacing it, so
 * {@link replace_keywords} re-opens the (tiny) model. Detections already queued are
 * kept; the decoder state is not.
 *
 * Like {@link Vad}, a hit is queued rather than signalled, because a GObject
 * signal emitted from inside {@link accept} would run JavaScript while the
 * detector's buffers are mid-update. Drain with {@link next_detection}.
 */

namespace GjsifySherpa {

    public class KeywordSpotter : GLib.Object {

        private Shim.Kws? handle = null;

        public string encoder { get; construct; }
        public string decoder { get; construct; }
        public string joiner { get; construct; }
        public string tokens { get; construct; }

        /** Keyword set, one token-encoded keyword per line. See the file header. */
        public string keywords { get; construct set; default = ""; }

        /** Bonus applied to keyword tokens while searching; higher fires more easily. */
        public float keywords_score { get; construct set; default = 1.0f; }

        /** Acceptance threshold; higher is more conservative. */
        public float keywords_threshold { get; construct set; default = 0.25f; }

        public int max_active_paths { get; construct set; default = 4; }

        /** Trailing blank frames required before a hit is final. */
        public int num_trailing_blanks { get; construct set; default = 1; }

        /** onnxruntime execution provider; %null is cpu. */
        public string? provider { get; construct set; default = null; }

        public int num_threads { get; construct set; default = 1; }
        public int sample_rate { get; construct set; default = 16000; }
        public int feature_dim { get; construct set; default = 80; }
        public bool enable_debug { get; construct set; default = false; }

        public bool is_open {
            get { return this.handle != null; }
        }

        public KeywordSpotter (string encoder, string decoder, string joiner, string tokens) {
            Object (encoder: encoder, decoder: decoder, joiner: joiner, tokens: tokens);
        }

        public void open () throws SherpaError {
            if (this.handle != null) {
                return;
            }

            require_file ("encoder", this.encoder);
            require_file ("decoder", this.decoder);
            require_file ("joiner", this.joiner);
            require_file ("tokens", this.tokens);

            if (this.keywords.strip () == "") {
                throw new SherpaError.OPEN_FAILED ("the keyword set is empty");
            }

            this.handle = Shim.Kws.open (this.encoder,
                                         this.decoder,
                                         this.joiner,
                                         this.tokens,
                                         this.keywords,
                                         this.provider,
                                         this.keywords_score,
                                         this.keywords_threshold,
                                         this.max_active_paths,
                                         this.num_trailing_blanks,
                                         this.num_threads,
                                         this.sample_rate,
                                         this.feature_dim,
                                         this.enable_debug ? 1 : 0);

            if (this.handle == null) {
                throw new SherpaError.OPEN_FAILED (
                    "sherpa-onnx refused the keyword spotter configuration (reason on stderr; "
                    + "a keyword with a token the model does not have is the usual cause)");
            }
        }

        public void close () {
            this.handle = null;
        }

        /** Replace the keyword set. Re-opens the model if it is open. */
        public void replace_keywords (string keywords) throws SherpaError {
            var was_open = this.handle != null;
            var old = this.keywords;
            this.keywords = keywords;
            if (!was_open) {
                return;
            }

            this.handle = null;
            try {
                this.open ();
            } catch (SherpaError e) {
                this.keywords = old;
                this.open ();
                throw e;
            }
        }

        private unowned Shim.Kws require_handle () throws SherpaError {
            if (this.handle == null) {
                throw new SherpaError.NOT_OPEN ("the keyword spotter is not open");
            }
            return this.handle;
        }

        /** Feed mono float samples in [-1, 1] at {@link sample_rate}; any length. */
        public void accept (float[] samples) throws SherpaError {
            this.require_handle ().accept (samples);
        }

        /**
         * Take the oldest queued detection. %false when none is queued.
         *
         * @keyword is the `@name` of the set entry (or its tokens when it has
         * none); @time is the stream position, in seconds of audio fed since
         * open or {@link reset}, at which the hit was decided — the live edge,
         * which trails the end of the phrase by the model's trailing blanks.
         */
        public bool next_detection (out string keyword, out double time) throws SherpaError {
            double t;
            var k = this.require_handle ().next (out t);
            if (k == null) {
                keyword = "";
                time = 0.0;
                return false;
            }
            keyword = (owned) k;
            time = t;
            return true;
        }

        /** Drop the decoder state and queued detections; the clock restarts at 0. */
        public void reset () throws SherpaError {
            this.require_handle ().reset ();
        }
    }
}
