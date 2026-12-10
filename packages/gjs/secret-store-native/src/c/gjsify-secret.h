/* GjsifySecret — the OS credential store behind a GObject API (ADR 0152).
 *
 * macOS: Keychain (Security.framework, generic passwords).
 * Windows: Credential Manager (wincred, generic credentials).
 * Elsewhere the library still builds, so g-ir-scanner can read it, and every
 * call fails with GJSIFY_SECRET_STORE_ERROR_UNAVAILABLE.
 *
 * g-ir-scanner reads THIS FILE ONLY (see meson.build): every annotation GJS and
 * node-gi rely on lives here. A secret is a UTF-8 string, passed through to the
 * OS and back. It is never logged and never part of an error message.
 */
#pragma once

#include <gio/gio.h>
#include <glib-object.h>

/* A PE DLL exports nothing unless told to; see the sibling bridges. */
#if defined(_WIN32)
#  if defined(GJSIFY_SECRET_COMPILATION)
#    define GJSIFY_SECRET_API __declspec(dllexport)
#  else
#    define GJSIFY_SECRET_API __declspec(dllimport)
#  endif
#else
#  define GJSIFY_SECRET_API
#endif

G_BEGIN_DECLS

/**
 * GJSIFY_SECRET_STORE_ERROR:
 *
 * Error domain for #GjsifySecretStore.
 */
#define GJSIFY_SECRET_STORE_ERROR (gjsify_secret_store_error_quark())
GJSIFY_SECRET_API GQuark gjsify_secret_store_error_quark(void);

/**
 * GjsifySecretStoreError:
 * @GJSIFY_SECRET_STORE_ERROR_FAILED: the OS store refused or failed. The message
 *   carries the OS's own reason, never a secret.
 * @GJSIFY_SECRET_STORE_ERROR_TOO_LARGE: the secret exceeds what the OS store
 *   keeps (Windows: 2560 bytes of UTF-8).
 * @GJSIFY_SECRET_STORE_ERROR_UNAVAILABLE: this platform has no OS store behind
 *   this library.
 * @GJSIFY_SECRET_STORE_ERROR_INVALID: a stored value is not valid UTF-8, or a
 *   key or namespace cannot be represented.
 *
 * Error codes for %GJSIFY_SECRET_STORE_ERROR.
 */
typedef enum {
    GJSIFY_SECRET_STORE_ERROR_FAILED,
    GJSIFY_SECRET_STORE_ERROR_TOO_LARGE,
    GJSIFY_SECRET_STORE_ERROR_UNAVAILABLE,
    GJSIFY_SECRET_STORE_ERROR_INVALID,
} GjsifySecretStoreError;

#define GJSIFY_SECRET_TYPE_STORE (gjsify_secret_store_get_type())
GJSIFY_SECRET_API G_DECLARE_FINAL_TYPE(GjsifySecretStore, gjsify_secret_store, GJSIFY_SECRET, STORE, GObject)

/**
 * gjsify_secret_store_new:
 * @name_space: the namespace; two namespaces never see each other's items
 *
 * Nothing touches the OS until the first call on the store.
 *
 * Returns: (transfer full): a new #GjsifySecretStore.
 */
GJSIFY_SECRET_API GjsifySecretStore *gjsify_secret_store_new(const gchar *name_space);

/**
 * gjsify_secret_store_get_namespace:
 * @self: a #GjsifySecretStore
 *
 * Returns: (transfer none): the namespace.
 */
GJSIFY_SECRET_API const gchar *gjsify_secret_store_get_namespace(GjsifySecretStore *self);

/**
 * gjsify_secret_store_get_async:
 * @self: a #GjsifySecretStore
 * @key: the item's key
 * @cancellable: (nullable): a #GCancellable
 * @callback: called when the lookup is done
 * @user_data: data for @callback
 *
 * Reads on a worker thread; the calling main loop is never blocked.
 */
GJSIFY_SECRET_API void gjsify_secret_store_get_async(GjsifySecretStore *self, const gchar *key,
    GCancellable *cancellable, GAsyncReadyCallback callback, gpointer user_data);

/**
 * gjsify_secret_store_get_finish:
 * @self: a #GjsifySecretStore
 * @result: the #GAsyncResult
 * @error: return location for a #GError
 *
 * Returns: (transfer full) (nullable): the secret, or %NULL when there is no
 *   such key (not an error).
 */
GJSIFY_SECRET_API gchar *gjsify_secret_store_get_finish(GjsifySecretStore *self, GAsyncResult *result, GError **error);

/**
 * gjsify_secret_store_set_async:
 * @self: a #GjsifySecretStore
 * @key: the item's key
 * @secret: the secret, UTF-8
 * @cancellable: (nullable): a #GCancellable
 * @callback: called when the write is done
 * @user_data: data for @callback
 *
 * Stores or replaces.
 */
GJSIFY_SECRET_API void gjsify_secret_store_set_async(GjsifySecretStore *self, const gchar *key, const gchar *secret,
    GCancellable *cancellable, GAsyncReadyCallback callback, gpointer user_data);

/**
 * gjsify_secret_store_set_finish:
 * @self: a #GjsifySecretStore
 * @result: the #GAsyncResult
 * @error: return location for a #GError
 *
 * Returns: %TRUE on success.
 */
GJSIFY_SECRET_API gboolean gjsify_secret_store_set_finish(GjsifySecretStore *self, GAsyncResult *result, GError **error);

/**
 * gjsify_secret_store_delete_async:
 * @self: a #GjsifySecretStore
 * @key: the item's key
 * @cancellable: (nullable): a #GCancellable
 * @callback: called when the removal is done
 * @user_data: data for @callback
 *
 * Removes one item. A missing key is not an error.
 */
GJSIFY_SECRET_API void gjsify_secret_store_delete_async(GjsifySecretStore *self, const gchar *key,
    GCancellable *cancellable, GAsyncReadyCallback callback, gpointer user_data);

/**
 * gjsify_secret_store_delete_finish:
 * @self: a #GjsifySecretStore
 * @result: the #GAsyncResult
 * @error: return location for a #GError
 *
 * Returns: %TRUE on success.
 */
GJSIFY_SECRET_API gboolean gjsify_secret_store_delete_finish(GjsifySecretStore *self, GAsyncResult *result, GError **error);

/**
 * gjsify_secret_store_keys_async:
 * @self: a #GjsifySecretStore
 * @cancellable: (nullable): a #GCancellable
 * @callback: called when the listing is done
 * @user_data: data for @callback
 *
 * Lists the keys of this namespace. Never reads a secret.
 */
GJSIFY_SECRET_API void gjsify_secret_store_keys_async(GjsifySecretStore *self,
    GCancellable *cancellable, GAsyncReadyCallback callback, gpointer user_data);

/**
 * gjsify_secret_store_keys_finish:
 * @self: a #GjsifySecretStore
 * @result: the #GAsyncResult
 * @error: return location for a #GError
 *
 * Returns: (transfer full) (array zero-terminated=1) (element-type utf8): the
 *   keys, in no particular order.
 */
GJSIFY_SECRET_API gchar **gjsify_secret_store_keys_finish(GjsifySecretStore *self, GAsyncResult *result, GError **error);

/**
 * gjsify_secret_store_clear_async:
 * @self: a #GjsifySecretStore
 * @cancellable: (nullable): a #GCancellable
 * @callback: called when the namespace is cleared
 * @user_data: data for @callback
 *
 * Removes every item of this namespace, then checks none stayed.
 */
GJSIFY_SECRET_API void gjsify_secret_store_clear_async(GjsifySecretStore *self,
    GCancellable *cancellable, GAsyncReadyCallback callback, gpointer user_data);

/**
 * gjsify_secret_store_clear_finish:
 * @self: a #GjsifySecretStore
 * @result: the #GAsyncResult
 * @error: return location for a #GError
 *
 * Returns: %TRUE when the namespace is empty afterwards; an error when some
 *   items stayed.
 */
GJSIFY_SECRET_API gboolean gjsify_secret_store_clear_finish(GjsifySecretStore *self, GAsyncResult *result, GError **error);

G_END_DECLS
