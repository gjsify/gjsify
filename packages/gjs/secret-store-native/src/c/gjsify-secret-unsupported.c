/* The backend of every host that has no OS store behind this library. It exists
 * so the library builds on Linux, where g-ir-scanner produces the GIR the win32
 * build compiles. Every call fails; there is no fallback to anything. */

#include "gjsify-secret.h"
#include "gjsify-secret-backend.h"

static void unavailable(GError **error)
{
    g_set_error_literal(error, GJSIFY_SECRET_STORE_ERROR, GJSIFY_SECRET_STORE_ERROR_UNAVAILABLE,
        "@gjsify/secret-store-native has no OS credential store on this platform");
}

gboolean gjsify_secret_backend_get(const gchar *name_space, const gchar *key, gchar **secret, GError **error)
{
    (void)name_space; (void)key; (void)secret;
    unavailable(error);
    return FALSE;
}

gboolean gjsify_secret_backend_set(const gchar *name_space, const gchar *key, const gchar *secret, GError **error)
{
    (void)name_space; (void)key; (void)secret;
    unavailable(error);
    return FALSE;
}

gboolean gjsify_secret_backend_delete(const gchar *name_space, const gchar *key, GError **error)
{
    (void)name_space; (void)key;
    unavailable(error);
    return FALSE;
}

gchar **gjsify_secret_backend_keys(const gchar *name_space, GError **error)
{
    (void)name_space;
    unavailable(error);
    return NULL;
}
