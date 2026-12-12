#pragma once
#include "esp_wifi.h"
// No "peer" area: an unregistered checkpoint broadcasts.
#define ESP_PARTITION_TYPE_DATA 1
typedef int esp_partition_subtype_t;
struct esp_partition_t { size_t size; };
inline const esp_partition_t *esp_partition_find_first(int, int, const char *) { return nullptr; }
inline esp_err_t esp_partition_read(const esp_partition_t *, size_t, void *, size_t) { return -1; }
inline esp_err_t esp_partition_erase_range(const esp_partition_t *, size_t, size_t) { return -1; }
inline esp_err_t esp_partition_write(const esp_partition_t *, size_t, const void *, size_t) { return -1; }
