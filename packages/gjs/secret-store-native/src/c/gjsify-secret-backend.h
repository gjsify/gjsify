/* The seam between the portable GObject layer and one OS store. Internal: not
 * scanned, not exported. Every function BLOCKS and runs on a worker thread.
 *
 * Errors carry the operation and the OS's own message; a secret never appears
 * in one. A missing item is not an error: get yields *secret == NULL, delete
 * succeeds, keys yields an empty list.
 */
#pragma once

#include <glib.h>

G_BEGIN_DECLS

gboolean gjsify_secret_backend_get(const gchar *name_space, const gchar *key, gchar **secret, GError **error);
gboolean gjsify_secret_backend_set(const gchar *name_space, const gchar *key, const gchar *secret, GError **error);
gboolean gjsify_secret_backend_delete(const gchar *name_space, const gchar *key, GError **error);
/* A NULL-terminated vector, or NULL with @error set. */
gchar **gjsify_secret_backend_keys(const gchar *name_space, GError **error);

/* Same prefix on both OSes; part of what is stored, so it must never change. */
#define GJSIFY_SECRET_SERVICE_PREFIX "org.gjsify.SecretStore:"

G_END_DECLS
