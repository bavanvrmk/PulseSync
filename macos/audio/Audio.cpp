#include <CoreAudio/CoreAudio.h>
#include <CoreFoundation/CoreFoundation.h>
#include <mach/mach_time.h>
#include <atomic>
#include <array>
#include <algorithm>
#include <cmath>
#include <cstring>
#include <vector>

namespace {
constexpr auto hardware = kAudioObjectSystemObject;
constexpr auto selector = kAudioHardwarePropertyDefaultOutputDevice;
AudioObjectPropertyAddress property(AudioObjectPropertySelector key) {
    return {key, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
}
template<class T>
T readProperty(AudioObjectID id, AudioObjectPropertySelector key) {
    T value{};
    auto address = property(key);
    UInt32 size = sizeof value;
    if (!id || AudioObjectGetPropertyData(id,&address,0,nullptr,&size,&value)) return {};
    return value;
}
AudioDeviceID endpoint() {
    auto address = property(kAudioHardwarePropertyTranslateUIDToDevice);
    CFStringRef uid = CFSTR("app.reeved.surround.51");
    AudioDeviceID id = 0;
    UInt32 bytes = sizeof id;
    if (AudioObjectGetPropertyData(hardware,&address,sizeof uid,&uid,&bytes,&id)) return 0;
    return id;
}
AudioDeviceID current() { return readProperty<AudioDeviceID>(hardware, selector); }
AudioDeviceID previous = 0, active = 0;
AudioDeviceIOProcID proc = nullptr;
bool usable(AudioDeviceID id) {
    AudioObjectPropertyAddress streams{kAudioDevicePropertyStreams, kAudioObjectPropertyScopeOutput, 0};
    UInt32 size = 0;
    return id && id != endpoint() && readProperty<UInt32>(id,kAudioDevicePropertyDeviceIsAlive) &&
        !AudioObjectGetPropertyDataSize(id,&streams,0,nullptr,&size) && size;
}
AudioDeviceID fallback() {
    if (usable(previous)) return previous;
    auto address = property(kAudioHardwarePropertyDevices);
    UInt32 size = 0;
    if (AudioObjectGetPropertyDataSize(hardware,&address,0,nullptr,&size)) return 0;
    std::vector<AudioDeviceID> ids(size/sizeof(AudioDeviceID));
    if (AudioObjectGetPropertyData(hardware,&address,0,nullptr,&size,ids.data())) return 0;
    for (auto id : ids)
        if (usable(id) && readProperty<UInt32>(id,kAudioDevicePropertyTransportType)==kAudioDeviceTransportTypeBuiltIn)
            return id;
    return 0;
}

// One HAL writer and one worker reader. Drop whole packets on overrun.
constexpr unsigned frames = 480, width = 6, capacity = 16;
struct Packet { uint64_t end; int16_t pcm[frames*width]; };
std::array<Packet,capacity> packets;
std::atomic<unsigned> head{0}, tail{0};
unsigned offset = 0;
double millisPerTick;
std::atomic<int> fault{0};
OSStatus capture(AudioObjectID, const AudioTimeStamp*, const AudioBufferList* input,
                 const AudioTimeStamp*, AudioBufferList* output, const AudioTimeStamp*, void*) {
    if (output) for (unsigned i=0; i<output->mNumberBuffers; ++i) {
        auto& b=output->mBuffers[i];
        if (b.mData) memset(b.mData,0,b.mDataByteSize);
    }
    if (!input || input->mNumberBuffers != 1 || input->mBuffers[0].mNumberChannels != width ||
        !input->mBuffers[0].mData) { fault.store(-1); return noErr; }
    auto src = static_cast<const float*>(input->mBuffers[0].mData);
    unsigned count = input->mBuffers[0].mDataByteSize/(width*sizeof(float));
    auto now = mach_absolute_time();
    unsigned write = head.load(std::memory_order_relaxed);
    for (unsigned f=0; f<count; ++f) {
        if (write-tail.load(std::memory_order_acquire) >= capacity) break;
        auto& packet = packets[write%capacity];
        for (unsigned c=0; c<width; ++c) {
            float x = *src++;
            packet.pcm[offset++] = std::isfinite(x) ?
                int16_t(std::clamp(x*32768.f,-32768.f,32767.f)) : 0;
        }
        if (offset==frames*width) {
            offset=0;
            packet.end=now-uint64_t((count-f-1)/(48.0*millisPerTick));
            head.store(++write,std::memory_order_release);
        }
    }
    return noErr;
}
}
extern "C" int routeState() {
    auto id = endpoint(), output = current();
    if (output && output!=id) previous = output;
    if (active && active!=id) return -1;
    return !id ? 0 : id==output ? 2 : 1;
}
extern "C" int chooseOutput(int enable) {
    auto id = endpoint();
    if (!id) return -1;
    if ((current()==id)==bool(enable)) return 0;
    if (enable) previous=current();
    auto target = enable ? id : fallback();
    if (!target) return -2;
    auto address = property(selector);
    return AudioObjectSetPropertyData(hardware,&address,0,nullptr,sizeof target,&target);
}
extern "C" void stopCapture() {
    if (proc) {
        AudioDeviceStop(active,proc);
        AudioDeviceDestroyIOProcID(active,proc);
        proc=nullptr;
    }
    active=0;
}
extern "C" int startCapture() {
    stopCapture();
    auto id=endpoint();
    if (!id || id!=current() || readProperty<Float64>(id,kAudioDevicePropertyNominalSampleRate)!=48000)
        return -1;
    mach_timebase_info_data_t info;
    mach_timebase_info(&info);
    millisPerTick=double(info.numer)/info.denom/1000000;
    offset=0; head=0; tail=0; fault=0;
    auto err=AudioDeviceCreateIOProcID(id,capture,nullptr,&proc);
    if (err) return err;
    active=id;
    err=AudioDeviceStart(id,proc);
    if (err) stopCapture();
    return err;
}
extern "C" int readPacket(int16_t* dest) {
    if (fault.load()) return -2;
    unsigned read = tail.load(std::memory_order_relaxed);
    if (read==head.load(std::memory_order_acquire)) return -1;
    auto& packet=packets[read%capacity];
    memcpy(dest,packet.pcm,sizeof packet.pcm);
    int age=int((mach_absolute_time()-packet.end)*millisPerTick);
    tail.store(read+1,std::memory_order_release);
    return age;
}
#ifdef TEST_CAPTURE
#include <cassert>
int main() {
    millisPerTick=1.0;
    float input[480*6]{};
    input[0]=1; input[1]=-1; input[2]=.25f; input[3]=NAN; input[4]=.5f; input[5]=-.125f;
    AudioBufferList list{1,{{6,sizeof input,input}}};
    int16_t result[480*6];
    for(int i=0;i<capacity+4;i++) capture(0,nullptr,&list,nullptr,nullptr,nullptr,nullptr);
    for(int i=0;i<capacity;i++) {
        assert(readPacket(result)>=0);
        assert(result[0]==32767 && result[1]==-32768 && result[2]==8192 && result[3]==0 &&
               result[4]==16384 && result[5]==-4096);
    }
    assert(readPacket(result)==-1);
    puts("Capture conversion and bounded queue passed");
}
#endif

#include <AudioToolbox/AudioToolbox.h>
// The local monitor is always bound to a specific non-loopback output.
extern "C" int outputName(unsigned index, char* name, int length) {
    auto propertyID=property(kAudioHardwarePropertyDevices);
    AudioDeviceID ids[128];
    UInt32 bytes=sizeof ids;
    if (AudioObjectGetPropertyData(hardware,&propertyID,0,nullptr,&bytes,ids) ||
        index >= bytes/sizeof(AudioDeviceID)) return -1;
    auto id=ids[index];
    if (!usable(id)) return 0;
    auto title=readProperty<CFStringRef>(id,kAudioObjectPropertyName);
    if (!title) return 0;
    bool ok=CFStringGetCString(title,name,length,kCFStringEncodingUTF8);
    CFRelease(title);
    return ok ? int(id) : 0;
}
namespace {
AudioQueueRef queue=nullptr;
constexpr unsigned poolSize=96;
AudioQueueBufferRef pool[poolSize]{};
std::atomic<bool> used[poolSize]{};
bool running=false;
AudioDeviceID sink=0;
uint64_t lastBlock=0;
void finished(void*,AudioQueueRef,AudioQueueBufferRef buffer) {
    for (unsigned i=0;i<poolSize;i++) if (pool[i]==buffer) {
        used[i]=false;
        return;
    }
}
}
extern "C" void stopMonitor() {
    if (queue) AudioQueueDispose(queue,true);
    queue=nullptr;
    running=false;
    sink=0;
}
extern "C" int startMonitor(int id) {
    stopMonitor();
    if (!usable(id)) return -1;
    auto uid=readProperty<CFStringRef>(id,kAudioDevicePropertyDeviceUID);
    if (!uid) return -1;
    AudioStreamBasicDescription format{48000,kAudioFormatLinearPCM,
        kAudioFormatFlagIsSignedInteger|kAudioFormatFlagIsPacked,2,1,2,1,16,0};
    auto err=AudioQueueNewOutput(&format,finished,nullptr,nullptr,nullptr,0,&queue);
    if (!err) err=AudioQueueSetProperty(queue,kAudioQueueProperty_CurrentDevice,&uid,sizeof uid);
    CFRelease(uid);
    for (unsigned i=0;!err && i<poolSize;i++) {
        used[i]=false;
        err=AudioQueueAllocateBuffer(queue,960,&pool[i]);
    }
    if (err) stopMonitor();
    else sink=id;
    return err;
}
extern "C" void monitor(const void* samples,int size,int delay) {
    if (!queue) return;
    auto now=mach_absolute_time();
    if (!size || (running && (now-lastBlock)*millisPerTick>120)) {
        AudioQueueStop(queue,true);
        running=false;
        for (auto& item:used) item=false;
    }
    if (size!=960) return;
    lastBlock=now;
    for (unsigned i=0;i<poolSize;i++) {
        if (used[i].exchange(true)) continue;
        auto b=pool[i];
        memcpy(b->mAudioData,samples,size);
        b->mAudioDataByteSize=size;
        if (AudioQueueEnqueueBuffer(queue,b,0,nullptr)) used[i]=false;
        else if (!running) {
            AudioTimeStamp due{};
            due.mHostTime=now+uint64_t(std::max(0,delay)/millisPerTick);
            due.mFlags=kAudioTimeStampHostTimeValid;
            running=AudioQueueStart(queue,&due)==noErr;
        }
        return;
    }
}
