cmake_minimum_required(VERSION 3.20)
project(dict_server VERSION 0.1.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
if(NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE Debug)
endif()

include(FetchContent)

# Crow (HTTP): an installed package when present, otherwise a pinned release.
find_package(Crow CONFIG QUIET)
if(NOT Crow_FOUND)
    set(CROW_INSTALL OFF CACHE BOOL "" FORCE)
    set(CROW_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
    set(CROW_BUILD_TESTS OFF CACHE BOOL "" FORCE)
    FetchContent_Declare(Crow GIT_REPOSITORY https://github.com/CrowCpp/Crow.git GIT_TAG v1.3.4 GIT_SHALLOW TRUE)
    FetchContent_MakeAvailable(Crow)
endif()

# libpqxx (PostgreSQL): same approach; needs libpq (libpq-dev).
find_package(libpqxx CONFIG QUIET)
if(NOT libpqxx_FOUND)
    set(SKIP_BUILD_TEST ON CACHE BOOL "" FORCE)
    set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
    FetchContent_Declare(libpqxx GIT_REPOSITORY https://github.com/jtv/libpqxx.git GIT_TAG 7.10.7 GIT_SHALLOW TRUE)
    FetchContent_MakeAvailable(libpqxx)
endif()

find_package(PkgConfig REQUIRED)
pkg_check_modules(SODIUM REQUIRED IMPORTED_TARGET libsodium)
pkg_check_modules(CURL REQUIRED IMPORTED_TARGET libcurl)
find_package(OpenSSL 3 REQUIRED) # Web Push: P-256 keys, ECDH, ECDSA, AES-GCM

add_executable(dict_server
    src/main.cpp
    src/core/Config.cpp
    src/core/Crypto.cpp
    src/core/Db.cpp
    src/core/HttpClient.cpp
    src/core/Migrator.cpp
    src/core/WebPush.cpp
    src/auth/Auth.cpp
    src/auth/Jwt.cpp
    src/http/Api.cpp
    src/http/AuthRoutes.cpp
    src/http/EntryRoutes.cpp
    src/http/PracticeRoutes.cpp
    src/http/SyncRoutes.cpp
    src/http/Store.cpp
    src/http/FileRoutes.cpp
    src/http/SettingsRoutes.cpp
    src/http/PushRoutes.cpp
    src/http/Reminders.cpp
    src/http/SystemRoutes.cpp
)
target_include_directories(dict_server PRIVATE src)
target_compile_definitions(dict_server PRIVATE DICT_VERSION="${PROJECT_VERSION}")
target_compile_options(dict_server PRIVATE -Wall -Wextra)
target_link_libraries(dict_server PRIVATE Crow::Crow pqxx PkgConfig::SODIUM PkgConfig::CURL OpenSSL::Crypto)
