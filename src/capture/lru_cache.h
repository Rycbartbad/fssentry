/// @file lru_cache.h
/// @brief 常数时间复杂度 LRU 缓存（std::list + std::unordered_map）
#pragma once

#include <cstddef>
#include <list>
#include <unordered_map>
#include <utility>

namespace fssentry {

template<typename K, typename V, size_t MaxSize = 32768>
class LRUCache {
    using Entry = std::pair<K, V>;
    using ListType = std::list<Entry>;
    using Iter = typename ListType::iterator;

public:
    LRUCache() = default;
    ~LRUCache() = default;

    LRUCache(const LRUCache&) = delete;
    LRUCache& operator=(const LRUCache&) = delete;

    void Put(const K& key, V value) {
        auto it = index_.find(key);
        if (it != index_.end()) {
            it->second->second = std::move(value);
            order_.splice(order_.begin(), order_, it->second);
            return;
        }
        if constexpr (MaxSize == 0) return;
        if (order_.size() >= MaxSize) {
            const K& evictKey = order_.back().first;
            index_.erase(evictKey);
            order_.pop_back();
        }
        order_.emplace_front(key, std::move(value));
        index_[order_.front().first] = order_.begin();
    }

    const V* Get(const K& key) {
        auto it = index_.find(key);
        if (it == index_.end()) return nullptr;
        order_.splice(order_.begin(), order_, it->second);
        return &it->second->second;
    }

    void Clear() {
        index_.clear();
        order_.clear();
    }

    size_t Size() const { return order_.size(); }

private:
    ListType order_;
    std::unordered_map<K, Iter> index_;
};

} // namespace fssentry
