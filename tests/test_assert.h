/// @file test_assert.h
/// @brief 不受 Release(NDEBUG) 影响的轻量级测试断言宏
#pragma once

#include <cstdlib>
#include <iostream>

#define TEST_CHECK(expr)                                                      \
    do {                                                                      \
        if (!(expr)) {                                                        \
            std::cerr << "[FAIL] " << __FILE__ << ":" << __LINE__             \
                      << " — condition failed: " << #expr << std::endl;       \
            std::exit(1);                                                     \
        }                                                                     \
    } while (false)
