add_executable(test_fssentry_core
    test_core.cpp
)
target_link_libraries(test_fssentry_core PRIVATE fssentry_core)
add_test(NAME fssentry_core_tests COMMAND test_fssentry_core)

add_executable(test_fssentry_protocol
    test_protocol.cpp
)
target_link_libraries(test_fssentry_protocol PRIVATE fssentry_core)
add_test(NAME fssentry_protocol_tests COMMAND test_fssentry_protocol)

add_executable(fssentry_noise_tests test_noise.cpp)
target_link_libraries(fssentry_noise_tests PRIVATE fssentry_core)
add_test(NAME fssentry_noise_tests COMMAND fssentry_noise_tests)

if(WIN32)
    add_executable(test_fssentry_win_integration
        test_win_integration.cpp
        ${CMAKE_SOURCE_DIR}/src/app/snapshot_worker.cpp
        ${CMAKE_SOURCE_DIR}/src/capture/process_tracker.cpp
        ${CMAKE_SOURCE_DIR}/src/daemon/pipe_server.cpp
        ${CMAKE_SOURCE_DIR}/src/daemon/win_backend.cpp
        ${CMAKE_SOURCE_DIR}/src/daemon/win_service.cpp
        ${CMAKE_SOURCE_DIR}/src/storage/snapshot_store.cpp
    )
    target_link_libraries(test_fssentry_win_integration PRIVATE
        fssentry_core
        bcrypt
        advapi32
    )
    add_test(NAME fssentry_win_integration_tests COMMAND test_fssentry_win_integration)
endif()
