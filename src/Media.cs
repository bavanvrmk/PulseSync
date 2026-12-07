using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Windows.Media.Control;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;

namespace PulseSync
{
sealed class Source
{
    public Session Session;
    public readonly string Id = Guid.NewGuid().ToString();
    public string Name, Title, Status;
    public bool Selected = true;
    public bool CanPlay, CanPause;
}
sealed class Media
{
    GlobalSystemMediaTransportControlsSessionManager manager;
    public List<Source> Sources = new List<Source>();
    public async Task Refresh()
    {
        if (manager == null)
            manager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        var found = new List<Source>();
        foreach (var session in manager.GetSessions())
        {
            try
            {
                var s = Sources.FirstOrDefault(x => x.Session == session) ??
                        new Source { Session = session };
                var id = session.SourceAppUserModelId.Split('!') [0].Split('_')[0];
                s.Name = id.Split('.').Last();
                var info = session.GetPlaybackInfo();
                s.Status = info.PlaybackStatus.ToString();
                s.CanPlay = info.Controls.IsPlayEnabled;
                s.CanPause = info.Controls.IsPauseEnabled;
                found.Add(s);
                var data = await session.TryGetMediaPropertiesAsync();
                s.Title = String.IsNullOrWhiteSpace(data.Title) ? s.Name : data.Title;
            }
            catch (Exception)
            { /* A player can disappear during enumeration. */
            }
        }
        Sources = found;
    }
    static async Task<bool> Set(Source source, bool play)
    {
        try
        {
            var state = source.Session.GetPlaybackInfo();
            if (state.PlaybackStatus ==
                (play ? GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing
                      : GlobalSystemMediaTransportControlsSessionPlaybackStatus.Paused))
                return true;
            if (play && state.Controls.IsPlayEnabled)
                return await source.Session.TryPlayAsync();
            if (!play && state.Controls.IsPauseEnabled)
                return await source.Session.TryPauseAsync();
        }
        catch (Exception)
        {
        }
        return false;
    }
    public async Task<string> Apply(bool play)
    {
        var result = await Task.WhenAll(Sources.Where(x => x.Selected).Select(x => Set(x, play)));
        if (result.Length == 0)
            return "No local sources selected";
        int ok = result.Count(x => x);
        return ok + " of " + result.Length + " local sources " + (play ? "playing" : "paused");
    }
}
}
