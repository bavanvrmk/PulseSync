// Core Audio HAL plug-in. Audio never leaves this process except through HAL.
#include <aspl/Driver.hpp>
#include <CoreAudio/AudioServerPlugIn.h>
#include <array>
#include <atomic>
#include <cstring>
#include <limits>

namespace {
constexpr unsigned channels = 6, ringSize = 32768;
constexpr int64_t empty = std::numeric_limits<int64_t>::min();
struct Slot {
    std::atomic<int64_t> time{empty};
    std::atomic<float> samples[channels]{};
};
static_assert(std::atomic<float>::is_always_lock_free && std::atomic<int64_t>::is_always_lock_free);

class Loopback final : public aspl::IORequestHandler, public aspl::ControlRequestHandler {
    std::array<Slot, ringSize> ring;
public:
    OSStatus OnStartIO() override {
        for (auto& slot : ring) slot.time.store(empty);
        return noErr;
    }
    void OnWriteMixedOutput(const std::shared_ptr<aspl::Stream>&, Float64, Float64 stamp,
                            const void* buffer, UInt32 bytes) override {
        auto src = static_cast<const float*>(buffer);
        for (int64_t t = int64_t(stamp); bytes >= channels * sizeof(float);
             ++t, bytes -= channels * sizeof(float)) {
            auto& slot = ring[t & (ringSize - 1)];
            slot.time.store(empty);
            for (auto& sample : slot.samples) sample.store(*src++);
            slot.time.store(t);
        }
    }
    void OnReadClientInput(const std::shared_ptr<aspl::Client>&, const std::shared_ptr<aspl::Stream>&,
                           Float64, Float64 stamp, void* buffer, UInt32 bytes) override {
        auto dst = static_cast<float*>(buffer);
        memset(buffer, 0, bytes);
        // HAL supplies capture and presentation times on the same sample clock.
        for (int64_t t = int64_t(stamp); bytes >= channels * sizeof(float);
             ++t, bytes -= channels * sizeof(float), dst += channels) {
            auto& slot = ring[t & (ringSize - 1)];
            if (slot.time.load() != t) continue;
            for (unsigned i = 0; i < channels; ++i) dst[i] = slot.samples[i].load();
            if (slot.time.load() != t) memset(dst, 0, channels * sizeof(float));
        }
    }
};

std::shared_ptr<aspl::Driver> makeDriver() {
    auto context = std::make_shared<aspl::Context>();
    aspl::DeviceParameters params;
    params.Name = "Reeved Surround";
    params.Manufacturer = "Reeved";
    params.DeviceUID = "app.reeved.surround.51";
    params.ModelUID = "app.reeved.surround";
    params.SampleRate = 48000;
    params.ChannelCount = channels;
    params.ZeroTimeStampPeriod = 512;
    params.CanBeDefaultForSystemSounds = false;
    auto device = std::make_shared<aspl::Device>(context, params);
    aspl::StreamParameters stream;
    stream.Format = {48000, kAudioFormatLinearPCM, kAudioFormatFlagsNativeFloatPacked,
                     24, 1, 24, channels, 32, 0};
    stream.Direction = aspl::Direction::Output;
    device->AddStreamWithControlsAsync(stream);
    stream.Direction = aspl::Direction::Input;
    device->AddStreamAsync(stream);
    auto io = std::make_shared<Loopback>();
    device->SetControlHandler(io);
    device->SetIOHandler(io);
    aspl::PluginParameters pluginParams;
    pluginParams.Manufacturer = "Reeved";
    auto plugin = std::make_shared<aspl::Plugin>(context, pluginParams);
    plugin->AddDevice(device);
    return std::make_shared<aspl::Driver>(context, plugin);
}
}

extern "C" void* ReevedFactory(CFAllocatorRef, CFUUIDRef type) {
    if (!CFEqual(type, kAudioServerPlugInTypeUUID)) return nullptr;
    static auto driver = makeDriver();
    return driver->GetReference();
}

#ifdef TEST_LOOPBACK
#include <cassert>
int main() {
    assert(ReevedFactory(nullptr, kAudioServerPlugInTypeUUID));
    auto io = std::make_unique<Loopback>();
    float sent[480 * channels], got[480 * channels];
    for (int i=0; i<480*channels; ++i) sent[i] = (i%19 - 9) / 12.f;
    io->OnStartIO();
    for (int n=0; n<100; ++n) {
        io->OnWriteMixedOutput({}, 0, n*480, sent, sizeof sent);
        io->OnReadClientInput({}, {}, 0, n*480, got, sizeof got);
        assert(!memcmp(got, sent, sizeof got));
    }
    io->OnReadClientInput({}, {}, 0, 0, got, sizeof got);
    for (auto sample : got) assert(sample == 0);
    io->OnStartIO();
    io->OnReadClientInput({}, {}, 0, 99*480, got, sizeof got);
    for (auto sample : got) assert(sample == 0);
    puts("HAL factory, six-channel loopback, wraparound and restart passed");
}
#endif
