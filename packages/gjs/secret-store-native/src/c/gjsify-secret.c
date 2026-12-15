/* The portable half: the GObject, GTask on a worker thread, `clear`. Everything
 * OS-specific is behind gjsify-secret-backend.h. */

#include "gjsify-secret.h"
#include "gjsify-secret-backend.h"

#include <string.h>

G_DEFINE_QUARK(gjsify-secret-store-error-quark, gjsify_secret_store_error)

struct _GjsifySecretStore {
    GObject parent_instance;
    gchar *name_space;
};

G_DEFINE_FINAL_TYPE(GjsifySecretStore, gjsify_secret_store, G_TYPE_OBJECT)

enum { PROP_0, PROP_NAMESPACE, N_PROPS };
static GParamSpec *properties[N_PROPS];

static void gjsify_secret_store_finalize(GObject *object)
{
    GjsifySecretStore *self = GJSIFY_SECRET_STORE(object);
    g_free(self->name_space);
    G_OBJECT_CLASS(gjsify_secret_store_parent_class)->finalize(object);
}

static void gjsify_secret_store_get_property(GObject *object, guint id, GValue *value, GParamSpec *pspec)
{
    GjsifySecretStore *self = GJSIFY_SECRET_STORE(object);
    switch (id) {
    case PROP_NAMESPACE:
        g_value_set_string(value, self->name_space);
        break;
    default:
        G_OBJECT_WARN_INVALID_PROPERTY_ID(object, id, pspec);
    }
}

static void gjsify_secret_store_set_property(GObject *object, guint id, const GValue *value, GParamSpec *pspec)
{
    GjsifySecretStore *self = GJSIFY_SECRET_STORE(object);
    switch (id) {
    case PROP_NAMESPACE:
        g_free(self->name_space);
        self->name_space = g_value_dup_string(value);
        break;
    default:
        G_OBJECT_WARN_INVALID_PROPERTY_ID(object, id, pspec);
    }
}

static void gjsify_secret_store_class_init(GjsifySecretStoreClass *klass)
{
    GObjectClass *object_class = G_OBJECT_CLASS(klass);
    object_class->finalize = gjsify_secret_store_finalize;
    object_class->get_property = gjsify_secret_store_get_property;
    object_class->set_property = gjsify_secret_store_set_property;

    /**
     * GjsifySecretStore:namespace:
     *
     * Two namespaces never see each other's items.
     */
    properties[PROP_NAMESPACE] = g_param_spec_string("namespace", NULL, NULL, "",
        G_PARAM_READWRITE | G_PARAM_CONSTRUCT_ONLY | G_PARAM_STATIC_STRINGS);
    g_object_class_install_properties(object_class, N_PROPS, properties);
}

static void gjsify_secret_store_init(GjsifySecretStore *self)
{
    (void)self;
}

GjsifySecretStore *gjsify_secret_store_new(const gchar *name_space)
{
    return g_object_new(GJSIFY_SECRET_TYPE_STORE, "namespace", name_space, NULL);
}

const gchar *gjsify_secret_store_get_namespace(GjsifySecretStore *self)
{
    g_return_val_if_fail(GJSIFY_SECRET_IS_STORE(self), NULL);
    return self->name_space;
}

/* ---- the operations ------------------------------------------------------ */

typedef struct {
    gchar *key;
    gchar *secret;
} OpData;

/* A password does not outlive its use in memory we control. */
static void wipe_and_free(gchar *text)
{
    if (text == NULL)
        return;
    volatile gchar *cursor = text;
    for (gsize i = strlen(text); i > 0; i--)
        *cursor++ = 0;
    g_free(text);
}

static void op_data_free(OpData *data)
{
    g_free(data->key);
    wipe_and_free(data->secret);
    g_free(data);
}

static gboolean reject_empty(const gchar *name_space, const gchar *key, GError **error)
{
    if (name_space == NULL || name_space[0] == '\0' || (key != NULL && key[0] == '\0')) {
        g_set_error_literal(error, GJSIFY_SECRET_STORE_ERROR, GJSIFY_SECRET_STORE_ERROR_INVALID,
            "a namespace and a key must not be empty");
        return FALSE;
    }
    return TRUE;
}

static void get_thread(GTask *task, gpointer source, gpointer task_data, GCancellable *cancellable)
{
    GjsifySecretStore *self = source;
    OpData *data = task_data;
    GError *error = NULL;
    gchar *secret = NULL;
    (void)cancellable;

    if (!reject_empty(self->name_space, data->key, &error) ||
        !gjsify_secret_backend_get(self->name_space, data->key, &secret, &error)) {
        g_task_return_error(task, error);
        return;
    }
    g_task_return_pointer(task, secret, (GDestroyNotify)wipe_and_free);
}

static void set_thread(GTask *task, gpointer source, gpointer task_data, GCancellable *cancellable)
{
    GjsifySecretStore *self = source;
    OpData *data = task_data;
    GError *error = NULL;
    (void)cancellable;

    if (!reject_empty(self->name_space, data->key, &error) ||
        !gjsify_secret_backend_set(self->name_space, data->key, data->secret, &error)) {
        g_task_return_error(task, error);
        return;
    }
    g_task_return_boolean(task, TRUE);
}

static void delete_thread(GTask *task, gpointer source, gpointer task_data, GCancellable *cancellable)
{
    GjsifySecretStore *self = source;
    OpData *data = task_data;
    GError *error = NULL;
    (void)cancellable;

    if (!reject_empty(self->name_space, data->key, &error) ||
        !gjsify_secret_backend_delete(self->name_space, data->key, &error)) {
        g_task_return_error(task, error);
        return;
    }
    g_task_return_boolean(task, TRUE);
}

static void keys_thread(GTask *task, gpointer source, gpointer task_data, GCancellable *cancellable)
{
    GjsifySecretStore *self = source;
    GError *error = NULL;
    gchar **keys;
    (void)task_data;
    (void)cancellable;

    if (!reject_empty(self->name_space, NULL, &error) ||
        (keys = gjsify_secret_backend_keys(self->name_space, &error)) == NULL) {
        g_task_return_error(task, error);
        return;
    }
    g_task_return_pointer(task, keys, (GDestroyNotify)g_strfreev);
}

/* `password_clear` of libsecret only removes what it can reach, and "forget this
 * namespace" must not report success over items that stayed: list again after. */
static void clear_thread(GTask *task, gpointer source, gpointer task_data, GCancellable *cancellable)
{
    GjsifySecretStore *self = source;
    GError *error = NULL;
    gchar **keys;
    (void)task_data;
    (void)cancellable;

    if (!reject_empty(self->name_space, NULL, &error) ||
        (keys = gjsify_secret_backend_keys(self->name_space, &error)) == NULL) {
        g_task_return_error(task, error);
        return;
    }
    for (gchar **key = keys; *key != NULL; key++) {
        if (!gjsify_secret_backend_delete(self->name_space, *key, &error)) {
            g_strfreev(keys);
            g_task_return_error(task, error);
            return;
        }
    }
    g_strfreev(keys);

    keys = gjsify_secret_backend_keys(self->name_space, &error);
    if (keys == NULL) {
        g_task_return_error(task, error);
        return;
    }
    guint left = g_strv_length(keys);
    g_strfreev(keys);
    if (left > 0) {
        g_task_return_new_error(task, GJSIFY_SECRET_STORE_ERROR, GJSIFY_SECRET_STORE_ERROR_FAILED,
            "clearing the namespace left %u item(s)", left);
        return;
    }
    g_task_return_boolean(task, TRUE);
}

static void start(GjsifySecretStore *self, const gchar *key, const gchar *secret, GCancellable *cancellable,
    GAsyncReadyCallback callback, gpointer user_data, gpointer tag, GTaskThreadFunc func)
{
    OpData *data = g_new0(OpData, 1);
    data->key = g_strdup(key);
    data->secret = g_strdup(secret);

    GTask *task = g_task_new(self, cancellable, callback, user_data);
    g_task_set_source_tag(task, tag);
    g_task_set_task_data(task, data, (GDestroyNotify)op_data_free);
    g_task_run_in_thread(task, func);
    g_object_unref(task);
}

void gjsify_secret_store_get_async(GjsifySecretStore *self, const gchar *key, GCancellable *cancellable,
    GAsyncReadyCallback callback, gpointer user_data)
{
    g_return_if_fail(GJSIFY_SECRET_IS_STORE(self));
    start(self, key, NULL, cancellable, callback, user_data, gjsify_secret_store_get_async, get_thread);
}

gchar *gjsify_secret_store_get_finish(GjsifySecretStore *self, GAsyncResult *result, GError **error)
{
    g_return_val_if_fail(g_task_is_valid(result, self), NULL);
    return g_task_propagate_pointer(G_TASK(result), error);
}

void gjsify_secret_store_set_async(GjsifySecretStore *self, const gchar *key, const gchar *secret,
    GCancellable *cancellable, GAsyncReadyCallback callback, gpointer user_data)
{
    g_return_if_fail(GJSIFY_SECRET_IS_STORE(self));
    start(self, key, secret, cancellable, callback, user_data, gjsify_secret_store_set_async, set_thread);
}

gboolean gjsify_secret_store_set_finish(GjsifySecretStore *self, GAsyncResult *result, GError **error)
{
    g_return_val_if_fail(g_task_is_valid(result, self), FALSE);
    return g_task_propagate_boolean(G_TASK(result), error);
}

void gjsify_secret_store_delete_async(GjsifySecretStore *self, const gchar *key, GCancellable *cancellable,
    GAsyncReadyCallback callback, gpointer user_data)
{
    g_return_if_fail(GJSIFY_SECRET_IS_STORE(self));
    start(self, key, NULL, cancellable, callback, user_data, gjsify_secret_store_delete_async, delete_thread);
}

gboolean gjsify_secret_store_delete_finish(GjsifySecretStore *self, GAsyncResult *result, GError **error)
{
    g_return_val_if_fail(g_task_is_valid(result, self), FALSE);
    return g_task_propagate_boolean(G_TASK(result), error);
}

void gjsify_secret_store_keys_async(GjsifySecretStore *self, GCancellable *cancellable,
    GAsyncReadyCallback callback, gpointer user_data)
{
    g_return_if_fail(GJSIFY_SECRET_IS_STORE(self));
    start(self, NULL, NULL, cancellable, callback, user_data, gjsify_secret_store_keys_async, keys_thread);
}

gchar **gjsify_secret_store_keys_finish(GjsifySecretStore *self, GAsyncResult *result, GError **error)
{
    g_return_val_if_fail(g_task_is_valid(result, self), NULL);
    return g_task_propagate_pointer(G_TASK(result), error);
}

void gjsify_secret_store_clear_async(GjsifySecretStore *self, GCancellable *cancellable,
    GAsyncReadyCallback callback, gpointer user_data)
{
    g_return_if_fail(GJSIFY_SECRET_IS_STORE(self));
    start(self, NULL, NULL, cancellable, callback, user_data, gjsify_secret_store_clear_async, clear_thread);
}

gboolean gjsify_secret_store_clear_finish(GjsifySecretStore *self, GAsyncResult *result, GError **error)
{
    g_return_val_if_fail(g_task_is_valid(result, self), FALSE);
    return g_task_propagate_boolean(G_TASK(result), error);
}
