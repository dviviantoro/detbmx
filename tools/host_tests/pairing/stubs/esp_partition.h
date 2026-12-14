#pragma once
// The "peer" area of the board's flash, where an install may put an address.
#include <stddef.h>
#include <stdint.h>

#define ESP_OK 0
#define ESP_PARTITION_TYPE_DATA 1
typedef int esp_err_t;
typedef int esp_partition_subtype_t;
struct esp_partition_t { size_t size; };

const esp_partition_t *esp_partition_find_first(int type, int subtype, const char *name);
esp_err_t esp_partition_read(const esp_partition_t *, size_t offset, void *out, size_t length);
esp_err_t esp_partition_erase_range(const esp_partition_t *, size_t offset, size_t length);
