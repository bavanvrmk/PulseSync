#import <AppKit/AppKit.h>
#include <CoreAudio/CoreAudio.h>

// This per-login helper watches only the default output UID. It never reads audio.
int main() {
    @autoreleasepool {
        AudioObjectPropertyAddress output = {kAudioHardwarePropertyDefaultOutputDevice,
            kAudioObjectPropertyScopeGlobal,kAudioObjectPropertyElementMain};
        __block bool wasSelected = false;
        auto check = ^{
            AudioDeviceID device = 0;
            UInt32 size = sizeof device;
            if (AudioObjectGetPropertyData(kAudioObjectSystemObject,&output,0,nullptr,&size,&device)) return;
            AudioObjectPropertyAddress key = {kAudioDevicePropertyDeviceUID,kAudioObjectPropertyScopeGlobal,0};
            CFStringRef uid = nullptr;
            size = sizeof uid;
            if (AudioObjectGetPropertyData(device,&key,0,nullptr,&size,&uid) || !uid) return;
            bool selected = CFEqual(uid,CFSTR("app.reeved.surround.51"));
            CFRelease(uid);
            if (selected && !wasSelected && ![NSRunningApplication runningApplicationsWithBundleIdentifier:@"app.pulsesync.studio"].count) {
                NSURL* url = [NSURL fileURLWithPath:@"/Applications/Reeved.app"];
                [[NSWorkspace sharedWorkspace] openApplicationAtURL:url
                    configuration:[NSWorkspaceOpenConfiguration configuration] completionHandler:nil];
            }
            wasSelected = selected;
        };
        if (AudioObjectAddPropertyListenerBlock(kAudioObjectSystemObject,&output,dispatch_get_main_queue(),
            ^(UInt32, const AudioObjectPropertyAddress*) { check(); })) return 1;
        check();
        [[NSRunLoop mainRunLoop] run];
    }
}
