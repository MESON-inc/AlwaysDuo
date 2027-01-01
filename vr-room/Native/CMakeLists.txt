# cmake -S vr-room/Native -B BUILD -A x64 -DUNITY_EDITOR="C:/Program Files/Unity/Hub/Editor/VERSION/Editor"
# cmake --build BUILD --config Release     Writes the DLLs to Assets/Plugins/x86_64
cmake_minimum_required(VERSION 3.20)
project(RoomNative CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded") # No Visual C++ runtime to install
set(PLUGINS ${CMAKE_SOURCE_DIR}/../Assets/Plugins/x86_64)

add_library(VoiceTap SHARED VoiceTap/voicetap.cpp)
target_link_libraries(VoiceTap PRIVATE mmdevapi.lib ole32.lib runtimeobject.lib)
add_executable(voicetap_test VoiceTap/test.cpp)
target_link_libraries(voicetap_test PRIVATE VoiceTap ole32.lib)
add_custom_command(TARGET voicetap_test POST_BUILD COMMAND ${CMAKE_COMMAND} -E copy_if_different $<TARGET_FILE:VoiceTap> $<TARGET_FILE_DIR:voicetap_test>)

add_library(WindowTap SHARED WindowTap/windowtap.cpp)
target_include_directories(WindowTap PRIVATE "${UNITY_EDITOR}/Data/PluginAPI")
target_compile_options(WindowTap PRIVATE /EHsc /utf-8)
target_link_libraries(WindowTap PRIVATE d3d11.lib dwmapi.lib windowsapp.lib)

set_target_properties(VoiceTap WindowTap PROPERTIES RUNTIME_OUTPUT_DIRECTORY_RELEASE ${PLUGINS})
