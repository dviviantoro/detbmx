#pragma once
#include "esp_wifi.h"
// The "peer" and "idle" areas of the running board: 4 KB each of pretend flash that survives a restart.
#define ESP_PARTITION_TYPE_DATA 1
typedef int esp_partition_subtype_t;
struct esp_partition_t { size_t size; int which; };   // which: 0 = peer, 1 = idle
const esp_partition_t *esp_partition_find_first(int type, int subtype, const char *name);
esp_err_t esp_partition_read(const esp_partition_t *, size_t offset, void *out, size_t length);
esp_err_t esp_partition_erase_range(const esp_partition_t *, size_t offset, size_t length);
esp_err_t esp_partition_write(const esp_partition_t *, size_t offset, const void *data, size_t length);
