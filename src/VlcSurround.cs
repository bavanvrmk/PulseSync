using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace PulseSync
{
// VLC supplies decoded PCM with its output PTS and invokes Display at the matching video presentation
// time.
sealed class VlcSurround : IDisposable
{
    const CallingConvention C = CallingConvention.Cdecl;
    const string Lib = "libvlc.dll";
    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
    [DllImport(Lib, CallingConvention = C)]
    static extern IntPtr libvlc_new(int count,
                                    [MarshalAs(UnmanagedType.LPArray,
                                               ArraySubType = UnmanagedType.LPStr)] string[] args);
    [DllImport(Lib, CallingConvention = C)]
    static extern void libvlc_release(IntPtr instance);
    [DllImport(Lib, CallingConvention = C)]
    static extern IntPtr libvlc_media_new_path(IntPtr instance, byte[] path);
    [DllImport(Lib, CallingConvention = C)]
    static extern void libvlc_media_release(IntPtr media);
    [DllImport(Lib, CallingConvention = C)]
    static extern IntPtr libvlc_media_player_new_from_media(IntPtr media);
    [DllImport(Lib, CallingConvention = C)]
    static extern int libvlc_media_player_play(IntPtr player);
    [DllImport(Lib, CallingConvention = C)]
    static extern void libvlc_media_player_stop(IntPtr player);
    [DllImport(Lib, CallingConvention = C)]
    static extern void libvlc_media_player_release(IntPtr player);
    [DllImport(Lib, CallingConvention = C)]
    static extern void libvlc_media_player_set_pause(IntPtr player, int pause);
    [DllImport(Lib, CallingConvention = C)]
    static extern int libvlc_media_player_get_state(IntPtr player);
    [DllImport(Lib, CallingConvention = C)]
    static extern long libvlc_media_player_get_time(IntPtr player);
    [DllImport(Lib, CallingConvention = C)]
    static extern long libvlc_media_player_get_length(IntPtr player);
    [DllImport(Lib, CallingConvention = C)]
    static extern void libvlc_media_player_set_time(IntPtr player, long ms);
    [DllImport(Lib, CallingConvention = C)]
    static extern long libvlc_clock();
    [UnmanagedFunctionPointer(C)]
    delegate int AudioSetup(IntPtr ctx, IntPtr format, ref uint rate, ref uint channels);
    [UnmanagedFunctionPointer(C)]
    delegate void AudioPlay(IntPtr ctx, IntPtr samples, uint frames, long pts);
    [UnmanagedFunctionPointer(C)]
    delegate uint VideoSetup(IntPtr ctx, IntPtr chroma, ref uint w, ref uint h, IntPtr pitches,
                             IntPtr lines);
    [UnmanagedFunctionPointer(C)]
    delegate void VideoCleanup(IntPtr ctx);
    [UnmanagedFunctionPointer(C)]
    delegate IntPtr VideoLock(IntPtr ctx, IntPtr planes);
    [UnmanagedFunctionPointer(C)]
    delegate void VideoDisplay(IntPtr ctx, IntPtr picture);
    [DllImport(Lib, CallingConvention = C)]
    static extern void libvlc_audio_set_callbacks(IntPtr p, AudioPlay play, IntPtr pause, IntPtr resume,
                                                  IntPtr flush, IntPtr drain, IntPtr ctx);
    [DllImport(Lib, CallingConvention = C)]
    static extern void libvlc_audio_set_format_callbacks(IntPtr p, AudioSetup setup, IntPtr cleanup);
    [DllImport(Lib, CallingConvention = C)]
    static extern void libvlc_video_set_callbacks(IntPtr p, VideoLock lockFn, IntPtr unlock,
                                                  VideoDisplay display, IntPtr ctx);
    [DllImport(Lib, CallingConvention = C)]
    static extern void libvlc_video_set_format_callbacks(IntPtr p, VideoSetup setup,
                                                         VideoCleanup cleanup);
    static readonly object libraryGate = new object();
    static IntPtr library;
    readonly SpeakerHub hub;
    readonly AudioSetup audioSetup;
    readonly AudioPlay audioPlay;
    readonly VideoSetup videoSetup;
    readonly VideoLock videoLock;
    readonly VideoCleanup videoCleanup;
    readonly VideoDisplay videoDisplay;
    readonly object gate = new object();
    readonly Queue<Frame> video = new Queue<Frame>();
    readonly Stack<byte[]> pool = new Stack<byte[]>();
    readonly DispatcherTimer timer;
    readonly Window owner;
    Window screen;
    Image image;
    WriteableBitmap bitmap;
    IntPtr instance, player;
    int channels, sourceChannels;
    sealed class Surface
    {
        public int Width, Height, Pitch;
        public IntPtr Raw, Aligned;
    }
    volatile bool active;
    long lastFrame, pausedPosition, latestDue;
    bool disposed, fullscreen;
    public int Delay { get; private set; }
    public string FileName { get; private set; }
    public int InputChannels
    {
        get {
            return sourceChannels;
        }
    }
    public long Presented { get; private set; }
    public long LastFrameLateness { get; private set; }
    public long Length
    {
        get {
            return player == IntPtr.Zero ? 0 : Math.Max(0, libvlc_media_player_get_length(player));
        }
    }
    public long Position
    {
        get {
            return !active ? pausedPosition : Math.Max(0, libvlc_media_player_get_time(player) - Delay);
        }
    }
    public bool Playing
    {
        get {
            return active;
        }
    }
    public string Error { get; private set; }
    sealed class Frame
    {
        public long Due;
        public int Width, Height, Pitch;
        public byte[] Pixels;
    }
    public VlcSurround(SpeakerHub hub, Window owner)
    {
        this.hub = hub;
        this.owner = owner;
        Delay = 1000;
        audioSetup = SetupAudio;
        audioPlay = Audio;
        videoSetup = SetupVideo;
        videoLock = Lock;
        videoDisplay = Display;
        videoCleanup = CleanupVideo;
        timer =
            new DispatcherTimer(DispatcherPriority.Render) { Interval = TimeSpan.FromMilliseconds(12) };
        timer.Tick += (s, e) => Present();
    }
    static void Load()
    {
        lock (libraryGate)
        {
            if (library != IntPtr.Zero)
                return;
            var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                                    "VideoLAN", "VLC", "libvlc.dll");
            if (!File.Exists(path))
                throw new IOException("Install 64-bit VLC 3 in Program Files/VideoLAN/VLC on the host.");
            library = LoadLibraryEx(path, IntPtr.Zero, 8);
            if (library == IntPtr.Zero)
                throw new IOException("Could not load 64-bit VLC and its dependencies.");
        }
    }
    public void Open(string path, int delay)
    {
        if (delay < 400 || delay > 2000)
            throw new ArgumentOutOfRangeException("delay");
        Load();
        ClosePlayer();
        Error = "";
        Delay = delay;
        string[] args = { "--ignore-config", "--no-video-title-show", "--no-osd", "--avcodec-hw=none",
                          "--no-stats" };
        instance = libvlc_new(args.Length, args);
        if (instance == IntPtr.Zero)
            throw new IOException("VLC could not initialize.");
        var media = libvlc_media_new_path(instance, System.Text.Encoding.UTF8.GetBytes(path + "\0"));
        if (media == IntPtr.Zero)
            throw new IOException("VLC could not open the file.");
        try
        {
            player = libvlc_media_player_new_from_media(media);
        }
        finally
        {
            libvlc_media_release(media);
        }
        if (player == IntPtr.Zero)
            throw new IOException("VLC could not create a player.");
        libvlc_audio_set_callbacks(player, audioPlay, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero,
                                   IntPtr.Zero);
        libvlc_audio_set_format_callbacks(player, audioSetup, IntPtr.Zero);
        libvlc_video_set_callbacks(player, videoLock, IntPtr.Zero, videoDisplay, IntPtr.Zero);
        libvlc_video_set_format_callbacks(player, videoSetup, videoCleanup);
        FileName = Path.GetFileName(path);
        pausedPosition = 0;
        timer.Start();
    }
    int SetupAudio(IntPtr ctx, IntPtr format, ref uint rate, ref uint count)
    {
        sourceChannels = (int)count;
        channels = count <= 2 ? (int)Math.Max(1, count) : 6;
        count = (uint)channels;
        rate = 48000;
        Marshal.Copy(new byte[] { 83, 49, 54, 78 }, 0, format, 4);
        return 0;
    }
    void Audio(IntPtr ctx, IntPtr data, uint frames, long pts)
    {
        if (!active || frames == 0 || channels == 0)
            return;
        long due = Room.Now + (pts - libvlc_clock()) / 1000 + Delay;
        for (int f = 0; f < frames;)
        {
            int n = (int)Math.Min(2400L, frames - f);
            var samples = new short[n * channels];
            Marshal.Copy(IntPtr.Add(data, f * channels * 2), samples, 0, samples.Length);
            lock (gate)
            {
                if (!active)
                    return;
                long at = due + f * 1000L / 48000;
                hub.Audio(samples, channels, at);
                latestDue = Math.Max(latestDue, at + n * 1000L / 48000);
            }
            f += n;
        }
    }
    uint SetupVideo(IntPtr ctx, IntPtr chroma, ref uint w, ref uint h, IntPtr pitches, IntPtr lines)
    {
        if (w == 0 || h == 0)
            return 0;
        double scale = Math.Min(1, Math.Min(1280.0 / w, 720.0 / h));
        var surface = new Surface { Width = Math.Max(1, (int)(w * scale)),
                                    Height = Math.Max(1, (int)(h * scale)) };
        w = (uint)surface.Width;
        h = (uint)surface.Height;
        surface.Pitch = (surface.Width * 4 + 31) & ~31;
        int rows = (surface.Height + 31) & ~31;
        surface.Raw = Marshal.AllocHGlobal(surface.Pitch * rows + 32);
        surface.Aligned = new IntPtr((surface.Raw.ToInt64() + 31) & ~31L);
        Marshal.WriteIntPtr(ctx, GCHandle.ToIntPtr(GCHandle.Alloc(surface)));
        Marshal.WriteInt32(pitches, surface.Pitch);
        Marshal.WriteInt32(lines, rows);
        Marshal.WriteInt32(chroma, 0x32335652);
        return 1;
    }
    static void CleanupVideo(IntPtr ctx)
    {
        var handle = GCHandle.FromIntPtr(ctx);
        var surface = (Surface)handle.Target;
        Marshal.FreeHGlobal(surface.Raw);
        handle.Free();
    }
    static IntPtr Lock(IntPtr ctx, IntPtr planes)
    {
        var surface = (Surface)GCHandle.FromIntPtr(ctx).Target;
        Marshal.WriteIntPtr(planes, surface.Aligned);
        return IntPtr.Zero;
    }
    void Display(IntPtr ctx, IntPtr picture)
    {
        var surface = (Surface)GCHandle.FromIntPtr(ctx).Target;
        lock (gate)
        {
            if (!active)
                return;
            long now = Room.Now;
            int size = surface.Pitch * surface.Height;
            // Keep delayed frames within a bounded memory budget on high frame rate sources.
            if (now - lastFrame < Math.Max(15, Delay * (long)size / (120 * 1024 * 1024)))
                return;
            lastFrame = now;
            byte[] buf = pool.Count > 0 ? pool.Pop() : null;
            if (buf == null || buf.Length != size)
                buf = new byte[size];
            Marshal.Copy(surface.Aligned, buf, 0, size);
            video.Enqueue(new Frame { Due = now + Delay, Width = surface.Width, Height = surface.Height,
                                      Pitch = surface.Pitch, Pixels = buf });
            latestDue = Math.Max(latestDue, now + Delay);
            while (video.Count > 2 && video.Peek().Due < now - 100)
                video.Dequeue();
        }
    }
    void Present()
    {
        long now = Room.Now;
        Frame frame = null;
        lock (gate)
        {
            while (video.Count > 0 && video.Peek().Due <= now)
            {
                if (frame != null)
                    pool.Push(frame.Pixels);
                frame = video.Dequeue();
            }
        }
        if (frame != null)
        {
            if (screen == null)
            {
                image = new Image { Stretch = Stretch.Uniform, Source = bitmap };
                fullscreen = false;
                screen = new Window { Title = "PulseSync · " + FileName,
                                      Width = 800,
                                      Height = 480,
                                      Background = Brushes.Black,
                                      Content = image,
                                      Owner = owner,
                                      ShowActivated = false };
                screen.MouseDoubleClick += (s, e) =>
                {
                    fullscreen = screen.WindowStyle != WindowStyle.None;
                    screen.WindowStyle = fullscreen ? WindowStyle.None : WindowStyle.SingleBorderWindow;
                    screen.WindowState = fullscreen ? WindowState.Maximized : WindowState.Normal;
                };
                screen.Closed += (s, e) =>
                {
                    screen = null;
                    if (!disposed && active)
                        Pause();
                };
                screen.Show();
            }
            if (bitmap == null || bitmap.PixelWidth != frame.Width || bitmap.PixelHeight != frame.Height)
            {
                bitmap =
                    new WriteableBitmap(frame.Width, frame.Height, 96, 96, PixelFormats.Bgr32, null);
                image.Source = bitmap;
            }
            bitmap.WritePixels(new Int32Rect(0, 0, frame.Width, frame.Height), frame.Pixels, frame.Pitch,
                               0);
            lock (gate) pool.Push(frame.Pixels);
            Presented++;
            LastFrameLateness = now - frame.Due;
        }
        if (active)
        {
            int state = libvlc_media_player_get_state(player);
            if (state == 7)
            {
                Error = "VLC could not decode this media.";
                Stop();
            }
            if (state == 6 && now > Interlocked.Read(ref latestDue) + 50)
            {
                Stop();
            }
        }
    }
    void Reset()
    {
        lock (gate)
        {
            video.Clear();
            pool.Clear();
            hub.Reset();
            latestDue = 0;
            lastFrame = 0;
        }
    }
    public void Play()
    {
        if (player == IntPtr.Zero || active)
            return;
        active = true;
        if (libvlc_media_player_play(player) != 0)
        {
            active = false;
            throw new IOException("VLC playback failed.");
        }
        if (pausedPosition > 0)
            libvlc_media_player_set_time(player, pausedPosition);
    }
    public void Pause()
    {
        if (!active)
            return;
        pausedPosition = Position;
        active = false;
        libvlc_media_player_set_pause(player, 1);
        Reset();
    }
    public void Seek(long ms)
    {
        if (player == IntPtr.Zero || Length <= 0)
            return;
        bool was = active;
        active = false;
        pausedPosition = Math.Max(0, Math.Min(ms, Length - 1));
        libvlc_media_player_set_time(player, pausedPosition);
        Reset();
        active = was;
    }
    public void Stop()
    {
        active = false;
        if (player != IntPtr.Zero)
            libvlc_media_player_stop(player);
        pausedPosition = 0;
        Reset();
    }
    void ClosePlayer()
    {
        timer.Stop();
        Stop();
        if (player != IntPtr.Zero)
        {
            libvlc_media_player_release(player);
            player = IntPtr.Zero;
        }
        if (instance != IntPtr.Zero)
        {
            libvlc_release(instance);
            instance = IntPtr.Zero;
        }
        if (screen != null)
            screen.Close();
        bitmap = null;
        sourceChannels = 0;
        Presented = 0;
        FileName = null;
    }
    public void Dispose()
    {
        disposed = true;
        ClosePlayer();
    }
}
}
