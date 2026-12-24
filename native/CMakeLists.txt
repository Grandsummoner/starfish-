cmake_minimum_required(VERSION 3.16)
project(starfish_dsp C)

set(CMAKE_C_STANDARD 99)
find_package(ALSA REQUIRED)
find_package(Threads REQUIRED)

add_library(starfish_dsp SHARED starfish_dsp.c starfish_gfx.c)
target_compile_options(starfish_dsp PRIVATE -O3 -Wall -Wextra -fPIC)
target_link_libraries(starfish_dsp PRIVATE ALSA::ALSA Threads::Threads m)

set_target_properties(starfish_dsp PROPERTIES
    OUTPUT_NAME "starfish_dsp"
    LIBRARY_OUTPUT_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/.."
)
