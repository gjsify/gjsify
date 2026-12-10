/* macOS backend: Keychain generic passwords (Security.framework).
 * service = "org.gjsify.SecretStore:<namespace>", account = key. */

#include "gjsify-secret.h"
#include "gjsify-secret-backend.h"

#include <CoreFoundation/CoreFoundation.h>
#include <Security/Security.h>

static void os_error(GError **error, const char *op, OSStatus status)
{
    CFStringRef msg = SecCopyErrorMessageString(status, NULL);
    char text[256] = "";
    if (msg != NULL) {
        CFStringGetCString(msg, text, sizeof text, kCFStringEncodingUTF8);
        CFRelease(msg);
    }
    g_set_error(error, GJSIFY_SECRET_STORE_ERROR, GJSIFY_SECRET_STORE_ERROR_FAILED,
        "Keychain %s failed (OSStatus %d): %s", op, (int)status, text);
}

static CFStringRef cfstr(const gchar *utf8)
{
    return CFStringCreateWithCString(kCFAllocatorDefault, utf8, kCFStringEncodingUTF8);
}

/* A query with class, service and (optionally) account set. Caller releases. */
static CFMutableDictionaryRef query_new(const gchar *name_space, const gchar *key)
{
    gchar *service = g_strconcat(GJSIFY_SECRET_SERVICE_PREFIX, name_space, NULL);
    CFStringRef cf_service = cfstr(service);
    g_free(service);
    CFMutableDictionaryRef q = CFDictionaryCreateMutable(kCFAllocatorDefault, 0,
        &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    CFDictionarySetValue(q, kSecClass, kSecClassGenericPassword);
    CFDictionarySetValue(q, kSecAttrService, cf_service);
    CFRelease(cf_service);
    if (key != NULL) {
        CFStringRef cf_key = cfstr(key);
        CFDictionarySetValue(q, kSecAttrAccount, cf_key);
        CFRelease(cf_key);
    }
    return q;
}

gboolean gjsify_secret_backend_get(const gchar *name_space, const gchar *key, gchar **secret, GError **error)
{
    CFMutableDictionaryRef q = query_new(name_space, key);
    CFDictionarySetValue(q, kSecReturnData, kCFBooleanTrue);
    CFDictionarySetValue(q, kSecMatchLimit, kSecMatchLimitOne);
    CFTypeRef result = NULL;
    OSStatus status = SecItemCopyMatching(q, &result);
    CFRelease(q);
    *secret = NULL;
    if (status == errSecItemNotFound)
        return TRUE;
    if (status != errSecSuccess) {
        os_error(error, "read", status);
        return FALSE;
    }
    CFDataRef data = result;
    CFIndex len = CFDataGetLength(data);
    gchar *text = g_strndup((const gchar *)CFDataGetBytePtr(data), len);
    CFRelease(data);
    if (!g_utf8_validate(text, -1, NULL)) {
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
    CFDataRef value = CFDataCreate(kCFAllocatorDefault, (const UInt8 *)secret, (CFIndex)strlen(secret));
    CFMutableDictionaryRef add = query_new(name_space, key);
    CFDictionarySetValue(add, kSecValueData, value);
    gchar *label_text = g_strconcat(GJSIFY_SECRET_SERVICE_PREFIX, name_space, NULL);
    CFStringRef label = cfstr(label_text);
    g_free(label_text);
    CFDictionarySetValue(add, kSecAttrLabel, label);
    CFRelease(label);

    OSStatus status = SecItemAdd(add, NULL);
    CFRelease(add);
    if (status == errSecDuplicateItem) {
        CFMutableDictionaryRef match = query_new(name_space, key);
        CFMutableDictionaryRef update = CFDictionaryCreateMutable(kCFAllocatorDefault, 0,
            &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
        CFDictionarySetValue(update, kSecValueData, value);
        status = SecItemUpdate(match, update);
        CFRelease(match);
        CFRelease(update);
    }
    CFRelease(value);
    if (status != errSecSuccess) {
        os_error(error, "write", status);
        return FALSE;
    }
    return TRUE;
}

gboolean gjsify_secret_backend_delete(const gchar *name_space, const gchar *key, GError **error)
{
    CFMutableDictionaryRef q = query_new(name_space, key);
    OSStatus status = SecItemDelete(q);
    CFRelease(q);
    if (status != errSecSuccess && status != errSecItemNotFound) {
        os_error(error, "delete", status);
        return FALSE;
    }
    return TRUE;
}

gchar **gjsify_secret_backend_keys(const gchar *name_space, GError **error)
{
    CFMutableDictionaryRef q = query_new(name_space, NULL);
    CFDictionarySetValue(q, kSecReturnAttributes, kCFBooleanTrue);
    CFDictionarySetValue(q, kSecMatchLimit, kSecMatchLimitAll);
    CFTypeRef result = NULL;
    OSStatus status = SecItemCopyMatching(q, &result);
    CFRelease(q);
    if (status == errSecItemNotFound)
        return g_new0(gchar *, 1);
    if (status != errSecSuccess) {
        os_error(error, "list", status);
        return NULL;
    }
    CFArrayRef items = result;
    CFIndex n = CFArrayGetCount(items);
    GPtrArray *keys = g_ptr_array_new();
    for (CFIndex i = 0; i < n; i++) {
        CFDictionaryRef attrs = CFArrayGetValueAtIndex(items, i);
        CFStringRef account = CFDictionaryGetValue(attrs, kSecAttrAccount);
        if (account == NULL)
            continue;
        CFIndex size = CFStringGetMaximumSizeForEncoding(CFStringGetLength(account), kCFStringEncodingUTF8) + 1;
        gchar *buf = g_malloc(size);
        if (CFStringGetCString(account, buf, size, kCFStringEncodingUTF8))
            g_ptr_array_add(keys, buf);
        else
            g_free(buf);
    }
    CFRelease(items);
    g_ptr_array_add(keys, NULL);
    return (gchar **)g_ptr_array_free(keys, FALSE);
}
