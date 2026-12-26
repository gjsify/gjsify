/* Windows backend: Credential Manager generic credentials (wincred).
 * TargetName = "org.gjsify.SecretStore:<namespace>/<key>", both escaped. */

#include "gjsify-secret.h"
#include "gjsify-secret-backend.h"

#include <windows.h>
#include <wincred.h>
#include <string.h>

/* Credential Manager compares target names without regard to case, the contract
 * does not: what Windows would fold (A-Z, non-ASCII) and '%' itself become "%xx"
 * in lower case. `also` names further characters to escape. */
static void append_escaped(GString *out, const gchar *text, const char *also)
{
    for (const guchar *p = (const guchar *)text; *p != '\0'; p++) {
        if (*p <= ' ' || *p >= 0x7f || g_ascii_isupper(*p) || *p == '%' || strchr(also, *p) != NULL)
            g_string_append_printf(out, "%%%02x", *p);
        else
            g_string_append_c(out, (gchar)*p);
    }
}

/* One string carries both parts, so a '/' in the namespace is escaped: otherwise
 * ("a", "b/c") and ("a/b", "c") are one item, and clearing "a" empties "a/b".
 * A '*' there would act as the wildcard of the CredEnumerateW filter. */
static gchar *target_for(const gchar *name_space, const gchar *key)
{
    GString *target = g_string_new(GJSIFY_SECRET_SERVICE_PREFIX);
    append_escaped(target, name_space, "/*");
    g_string_append_c(target, '/');
    append_escaped(target, key, "");
    return g_string_free(target, FALSE);
}

static void win_error(GError **error, const char *op, DWORD code)
{
    wchar_t *buf = NULL;
    gchar *text = NULL;
    if (FormatMessageW(FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS,
            NULL, code, 0, (LPWSTR)&buf, 0, NULL) && buf != NULL) {
        text = g_utf16_to_utf8((const gunichar2 *)buf, -1, NULL, NULL, NULL);
        LocalFree(buf);
    }
    g_set_error(error, GJSIFY_SECRET_STORE_ERROR, GJSIFY_SECRET_STORE_ERROR_FAILED,
        "Credential Manager %s failed (error %lu): %s", op, (unsigned long)code, text ? g_strstrip(text) : "");
    g_free(text);
}

static wchar_t *to_wide(const gchar *utf8, GError **error)
{
    wchar_t *w = (wchar_t *)g_utf8_to_utf16(utf8, -1, NULL, NULL, NULL);
    if (w == NULL)
        g_set_error_literal(error, GJSIFY_SECRET_STORE_ERROR, GJSIFY_SECRET_STORE_ERROR_INVALID,
            "a key or namespace is not valid UTF-8");
    return w;
}

/* Validated before escaping, which turns any byte into valid ASCII. */
static wchar_t *wide_target(const gchar *name_space, const gchar *key, GError **error)
{
    if (!g_utf8_validate(name_space, -1, NULL) || !g_utf8_validate(key, -1, NULL)) {
        g_set_error_literal(error, GJSIFY_SECRET_STORE_ERROR, GJSIFY_SECRET_STORE_ERROR_INVALID,
            "a key or namespace is not valid UTF-8");
        return NULL;
    }
    gchar *target = target_for(name_space, key);
    wchar_t *wtarget = to_wide(target, error);
    g_free(target);
    return wtarget;
}

gboolean gjsify_secret_backend_get(const gchar *name_space, const gchar *key, gchar **secret, GError **error)
{
    wchar_t *wtarget = wide_target(name_space, key, error);
    if (wtarget == NULL)
        return FALSE;
    PCREDENTIALW cred = NULL;
    BOOL ok = CredReadW(wtarget, CRED_TYPE_GENERIC, 0, &cred);
    DWORD code = GetLastError();
    g_free(wtarget);
    *secret = NULL;
    if (!ok) {
        if (code == ERROR_NOT_FOUND)
            return TRUE;
        win_error(error, "read", code);
        return FALSE;
    }
    gchar *text = g_strndup((const gchar *)cred->CredentialBlob, cred->CredentialBlobSize);
    SecureZeroMemory(cred->CredentialBlob, cred->CredentialBlobSize);
    CredFree(cred);
    if (!g_utf8_validate(text, -1, NULL)) {
        SecureZeroMemory(text, strlen(text));
        g_free(text);
        g_set_error_literal(error, GJSIFY_SECRET_STORE_ERROR, GJSIFY_SECRET_STORE_ERROR_INVALID,
            "the stored value is not valid UTF-8");
        return FALSE;
    }
    *secret = text;
    return TRUE;
}

gboolean gjsify_secret_backend_set(const gchar *name_space, const gchar *key, const gchar *secret, GError **error)
{
    gsize len = strlen(secret);
    if (len > CRED_MAX_CREDENTIAL_BLOB_SIZE) {
        g_set_error(error, GJSIFY_SECRET_STORE_ERROR, GJSIFY_SECRET_STORE_ERROR_TOO_LARGE,
            "the secret is %" G_GSIZE_FORMAT " bytes; Credential Manager keeps at most %d bytes",
            len, (int)CRED_MAX_CREDENTIAL_BLOB_SIZE);
        return FALSE;
    }
    wchar_t *wtarget = wide_target(name_space, key, error);
    if (wtarget == NULL)
        return FALSE;
    CREDENTIALW cred = {0};
    cred.Type = CRED_TYPE_GENERIC;
    cred.TargetName = wtarget;
    cred.CredentialBlobSize = (DWORD)len;
    cred.CredentialBlob = (LPBYTE)secret;
    cred.Persist = CRED_PERSIST_LOCAL_MACHINE;
    BOOL ok = CredWriteW(&cred, 0);
    DWORD code = GetLastError();
    g_free(wtarget);
    if (!ok) {
        win_error(error, "write", code);
        return FALSE;
    }
    return TRUE;
}

gboolean gjsify_secret_backend_delete(const gchar *name_space, const gchar *key, GError **error)
{
    wchar_t *wtarget = wide_target(name_space, key, error);
    if (wtarget == NULL)
        return FALSE;
    BOOL ok = CredDeleteW(wtarget, CRED_TYPE_GENERIC, 0);
    DWORD code = GetLastError();
    g_free(wtarget);
    if (!ok && code != ERROR_NOT_FOUND) {
        win_error(error, "delete", code);
        return FALSE;
    }
    return TRUE;
}

gchar **gjsify_secret_backend_keys(const gchar *name_space, GError **error)
{
    gchar *prefix = target_for(name_space, "");
    gsize prefix_len = strlen(prefix);
    gchar *filter = g_strconcat(prefix, "*", NULL);
    wchar_t *wfilter = to_wide(filter, error);
    g_free(filter);
    if (wfilter == NULL) {
        g_free(prefix);
        return NULL;
    }
    DWORD count = 0;
    PCREDENTIALW *creds = NULL;
    BOOL ok = CredEnumerateW(wfilter, 0, &count, &creds);
    DWORD code = GetLastError();
    g_free(wfilter);
    if (!ok) {
        g_free(prefix);
        if (code == ERROR_NOT_FOUND)
            return g_new0(gchar *, 1);
        win_error(error, "list", code);
        return NULL;
    }
    GPtrArray *keys = g_ptr_array_new();
    for (DWORD i = 0; i < count; i++) {
        if (creds[i]->Type != CRED_TYPE_GENERIC)
            continue;
        gchar *name = g_utf16_to_utf8((const gunichar2 *)creds[i]->TargetName, -1, NULL, NULL, NULL);
        if (name != NULL && g_str_has_prefix(name, prefix)) {
            gchar *key = g_uri_unescape_string(name + prefix_len, NULL);
            if (key != NULL)
                g_ptr_array_add(keys, key);
        }
        g_free(name);
    }
    CredFree(creds);
    g_free(prefix);
    g_ptr_array_add(keys, NULL);
    return (gchar **)g_ptr_array_free(keys, FALSE);
}
