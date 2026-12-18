param(
  [int]$Port = 8123
)

$Root = $PSScriptRoot

$CSharpCode = @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace BorderTriggerServer {
  public class ClientConn {
    public string Id;
    public int Seq;
    public TcpClient Tcp;
    public NetworkStream Stream;
    public object SendLock = new object();
    public string RoomId;
    public volatile bool Closed = false;
  }

  public class RoomMember {
    public string Id;
    public string Name;
    public string Team;
    public bool Ready;
    public Dictionary<string, object> Stats;
    public Dictionary<string, object> Loadout;
  }

  public class MatchFighter {
    public string Id;
    public string Name;
    public string Team;
    public int Slot;
    public bool IsAI;
    public string Role;
    public Dictionary<string, object> Stats;
    public Dictionary<string, object> Loadout;
    public int MaxTrion;
    public int Trion;
    public bool Alive;
    public int Kills;
    public int DamageDealt;
    public int DamageTaken;
  }

  public class MatchState {
    public DateTime StartedAt;
    public Dictionary<string, MatchFighter> Fighters = new Dictionary<string, MatchFighter>();
    public bool Ended = false;
  }

  public class Room {
    public string Id;
    public string Format;
    public int TeamSize;
    public string[] Teams;
    public bool IsRankWar;
    public string MapId;
    public string WeatherId;
    public string CpuDifficulty;
    public string CpuPreset;
    public Dictionary<string, object> CpuLoadout;
    public string HostId;
    public string State; // lobby | playing | ended
    public bool IsQuickMatch;
    public List<RoomMember> Members = new List<RoomMember>();
    public MatchState Match;
  }

  public class QuickItem {
    public string ClientId;
    public string Name;
    public string MapId;
    public string WeatherId;
    public Dictionary<string, object> Stats;
    public Dictionary<string, object> Loadout;
    public DateTime JoinedAt;
  }

  public class PvPServer {
    private readonly string rootDir;
    private readonly int port;
    private TcpListener listener;
    private volatile bool running = false;

    private readonly object sync = new object();
    private int nextClientSeq = 1;
    private readonly Random rng = new Random();
    private readonly Dictionary<string, ClientConn> clients = new Dictionary<string, ClientConn>();
    private readonly Dictionary<string, Room> rooms = new Dictionary<string, Room>();
    private readonly Dictionary<string, List<QuickItem>> quickQueues = new Dictionary<string, List<QuickItem>> {
      { "1v1", new List<QuickItem>() },
      { "2v2", new List<QuickItem>() },
      { "3v3", new List<QuickItem>() },
      { "rank3", new List<QuickItem>() },
      { "rank4", new List<QuickItem>() },
    };

    private static readonly Dictionary<string, string> MimeTypes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
      { ".html", "text/html; charset=utf-8" },
      { ".css",  "text/css; charset=utf-8" },
      { ".js",   "application/javascript; charset=utf-8" },
      { ".mjs",  "application/javascript; charset=utf-8" },
      { ".json", "application/json; charset=utf-8" },
      { ".svg",  "image/svg+xml" },
      { ".png",  "image/png" },
      { ".jpg",  "image/jpeg" },
      { ".jpeg", "image/jpeg" },
      { ".ico",  "image/x-icon" },
      { ".woff2","font/woff2" },
    };

    private static readonly string RoomChars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    public PvPServer(string rootDir, int port) {
      this.rootDir = Path.GetFullPath(rootDir);
      this.port = port;
    }

    private JavaScriptSerializer NewJson() {
      var js = new JavaScriptSerializer();
      js.MaxJsonLength = 4 * 1024 * 1024;
      return js;
    }

    public void Start() {
      listener = new TcpListener(IPAddress.Any, port);
      listener.Start();
      running = true;

      Console.WriteLine("========================================================");
      Console.WriteLine("  BORDER TRIGGER - HTTP + WebSocket PvP Server (.NET)");
      Console.WriteLine("  Local : http://localhost:" + port);
      try {
        var host = Dns.GetHostEntry(Dns.GetHostName());
        foreach (var ip in host.AddressList) {
          if (ip.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(ip)) {
            Console.WriteLine("  LAN   : http://" + ip + ":" + port);
          }
        }
      } catch {}
      Console.WriteLine("========================================================");

      var timer = new Timer(_ => TickQuickQueues(), null, 2000, 2000);

      try {
        while (running) {
          TcpClient tcp = listener.AcceptTcpClient();
          tcp.NoDelay = true;
          ThreadPool.QueueUserWorkItem(_ => HandleTcp(tcp));
        }
      } finally {
        timer.Dispose();
      }
    }

    public void Stop() {
      running = false;
      try { if (listener != null) listener.Stop(); } catch {}
    }

    private void HandleTcp(TcpClient tcp) {
      try {
        NetworkStream stream = tcp.GetStream();
        string headerText = ReadHttpHeaders(stream);
        if (string.IsNullOrEmpty(headerText)) {
          tcp.Close();
          return;
        }

        string[] lines = headerText.Split(new[] { "\r\n" }, StringSplitOptions.None);
        if (lines.Length == 0) { tcp.Close(); return; }

        string[] reqParts = lines[0].Split(' ');
        if (reqParts.Length < 2) { tcp.Close(); return; }

        string method = reqParts[0].ToUpperInvariant();
        string rawUrl = reqParts[1];
        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        for (int i = 1; i < lines.Length; i++) {
          int colon = lines[i].IndexOf(':');
          if (colon > 0) {
            string k = lines[i].Substring(0, colon).Trim();
            string v = lines[i].Substring(colon + 1).Trim();
            headers[k] = v;
          }
        }

        string upgrade;
        string wsKey;
        if (headers.TryGetValue("Upgrade", out upgrade) &&
            upgrade.IndexOf("websocket", StringComparison.OrdinalIgnoreCase) >= 0 &&
            headers.TryGetValue("Sec-WebSocket-Key", out wsKey)) {
          HandleWebSocket(tcp, stream, wsKey);
          return;
        }

        HandleHttpStatic(stream, method, rawUrl);
        tcp.Close();
      } catch {
        try { tcp.Close(); } catch {}
      }
    }

    private string ReadHttpHeaders(NetworkStream stream) {
      var buf = new MemoryStream();
      byte[] b = new byte[1];
      int matched = 0;
      stream.ReadTimeout = 10000;
      while (buf.Length < 32768) {
        int n = stream.Read(b, 0, 1);
        if (n <= 0) return null;
        buf.WriteByte(b[0]);
        if ((matched == 0 && b[0] == '\r') ||
            (matched == 1 && b[0] == '\n') ||
            (matched == 2 && b[0] == '\r') ||
            (matched == 3 && b[0] == '\n')) {
          matched++;
          if (matched == 4) break;
        } else {
          matched = (b[0] == '\r') ? 1 : 0;
        }
      }
      stream.ReadTimeout = Timeout.Infinite;
      return Encoding.UTF8.GetString(buf.ToArray());
    }

    private void HandleHttpStatic(NetworkStream stream, string method, string rawUrl) {
      string urlPath = rawUrl.Split('?')[0];
      if (urlPath == "/health") {
        int rCount, cCount;
        lock (sync) { rCount = rooms.Count; cCount = clients.Count; }
        string json = "{\"ok\":true,\"rooms\":" + rCount + ",\"clients\":" + cCount + "}";
        WriteHttpResponse(stream, 200, "OK", "application/json; charset=utf-8", Encoding.UTF8.GetBytes(json));
        return;
      }

      string rel = Uri.UnescapeDataString(urlPath).TrimStart('/');
      if (string.IsNullOrWhiteSpace(rel)) rel = "index.html";
      string full = Path.GetFullPath(Path.Combine(rootDir, rel.Replace('/', Path.DirectorySeparatorChar)));

      if (!full.StartsWith(rootDir, StringComparison.OrdinalIgnoreCase) || !File.Exists(full)) {
        WriteHttpResponse(stream, 404, "Not Found", "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("404 Not Found"));
        return;
      }

      string ext = Path.GetExtension(full);
      string mime;
      if (!MimeTypes.TryGetValue(ext, out mime)) mime = "application/octet-stream";
      byte[] body = File.ReadAllBytes(full);
      WriteHttpResponse(stream, 200, "OK", mime, method == "HEAD" ? new byte[0] : body, body.Length);
    }

    private void WriteHttpResponse(NetworkStream stream, int code, string status, string contentType, byte[] body, int contentLen = -1) {
      if (contentLen < 0) contentLen = body.Length;
      string header =
        "HTTP/1.1 " + code + " " + status + "\r\n" +
        "Content-Type: " + contentType + "\r\n" +
        "Content-Length: " + contentLen + "\r\n" +
        "Cache-Control: no-store\r\n" +
        "Connection: close\r\n\r\n";
      byte[] hBytes = Encoding.UTF8.GetBytes(header);
      stream.Write(hBytes, 0, hBytes.Length);
      if (body.Length > 0) stream.Write(body, 0, body.Length);
      stream.Flush();
    }

    private void HandleWebSocket(TcpClient tcp, NetworkStream stream, string wsKey) {
      string accept;
      using (var sha1 = SHA1.Create()) {
        byte[] hash = sha1.ComputeHash(Encoding.UTF8.GetBytes(wsKey.Trim() + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"));
        accept = Convert.ToBase64String(hash);
      }

      string handshake =
        "HTTP/1.1 101 Switching Protocols\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
      byte[] hsBytes = Encoding.UTF8.GetBytes(handshake);
      stream.Write(hsBytes, 0, hsBytes.Length);
      stream.Flush();

      ClientConn client;
      lock (sync) {
        int seq = nextClientSeq++;
        string cid = "p_" + seq + "_" + rng.Next(1000, 9999);
        client = new ClientConn { Id = cid, Seq = seq, Tcp = tcp, Stream = stream };
        clients[cid] = client;
      }

      SendJson(client, new Dictionary<string, object> {
        { "type", "welcome" },
        { "clientId", client.Id },
        { "serverVersion", "1.3.0-ps1" },
      });

      try {
        while (!client.Closed && running) {
          string text = ReadWsTextFrame(stream, client);
          if (text == null) break;
          if (text.Length == 0) continue;
          ProcessClientMessage(client, text);
        }
      } catch {
        // Socket closed
      } finally {
        client.Closed = true;
        lock (sync) {
          RemoveFromQuickQueuesLocked(client.Id);
          LeaveRoomLocked(client);
          clients.Remove(client.Id);
        }
        try { tcp.Close(); } catch {}
      }
    }

    private bool ReadExact(NetworkStream stream, byte[] buf, int count) {
      int off = 0;
      while (off < count) {
        int n = stream.Read(buf, off, count - off);
        if (n <= 0) return false;
        off += n;
      }
      return true;
    }

    private string ReadWsTextFrame(NetworkStream stream, ClientConn client) {
      var msgStream = new MemoryStream();
      while (true) {
        byte[] hdr = new byte[2];
        if (!ReadExact(stream, hdr, 2)) return null;

        bool fin = (hdr[0] & 0x80) != 0;
        int opcode = hdr[0] & 0x0F;
        bool masked = (hdr[1] & 0x80) != 0;
        long payloadLen = hdr[1] & 0x7F;

        if (payloadLen == 126) {
          byte[] ext = new byte[2];
          if (!ReadExact(stream, ext, 2)) return null;
          payloadLen = (ext[0] << 8) | ext[1];
        } else if (payloadLen == 127) {
          byte[] ext = new byte[8];
          if (!ReadExact(stream, ext, 8)) return null;
          payloadLen = 0;
          for (int i = 0; i < 8; i++) payloadLen = (payloadLen << 8) | ext[i];
        }

        if (payloadLen > 2 * 1024 * 1024) return null;

        byte[] mask = null;
        if (masked) {
          mask = new byte[4];
          if (!ReadExact(stream, mask, 4)) return null;
        }

        byte[] data = new byte[payloadLen];
        if (payloadLen > 0 && !ReadExact(stream, data, (int)payloadLen)) return null;
        if (masked) {
          for (int i = 0; i < data.Length; i++) data[i] = (byte)(data[i] ^ mask[i % 4]);
        }

        if (opcode == 8) return null; // Close
        if (opcode == 9) {
          SendWsFrame(client, 0x0A, data); // Pong
          continue;
        }
        if (opcode == 10) continue; // Pong

        if (data.Length > 0) msgStream.Write(data, 0, data.Length);
        if (fin) break;
      }
      return Encoding.UTF8.GetString(msgStream.ToArray());
    }

    private void SendWsFrame(ClientConn client, byte opcode, byte[] payload) {
      if (client == null || client.Closed) return;
      try {
        lock (client.SendLock) {
          if (client.Closed) return;
          var ms = new MemoryStream();
          ms.WriteByte((byte)(0x80 | (opcode & 0x0F)));
          int len = payload.Length;
          if (len < 126) {
            ms.WriteByte((byte)len);
          } else if (len < 65536) {
            ms.WriteByte(126);
            ms.WriteByte((byte)((len >> 8) & 0xFF));
            ms.WriteByte((byte)(len & 0xFF));
          } else {
            ms.WriteByte(127);
            byte[] lenBytes = BitConverter.GetBytes((long)len);
            if (BitConverter.IsLittleEndian) Array.Reverse(lenBytes);
            ms.Write(lenBytes, 0, 8);
          }
          if (len > 0) ms.Write(payload, 0, len);
          byte[] frame = ms.ToArray();
          client.Stream.Write(frame, 0, frame.Length);
        }
      } catch {
        client.Closed = true;
      }
    }

    private void SendJson(ClientConn client, object obj) {
      if (client == null || client.Closed) return;
      string json = NewJson().Serialize(obj);
      SendWsFrame(client, 0x01, Encoding.UTF8.GetBytes(json));
    }

    private void BroadcastRoomLocked(Room room, object obj, string excludeId = null) {
      string json = NewJson().Serialize(obj);
      byte[] bytes = Encoding.UTF8.GetBytes(json);
      foreach (var m in room.Members) {
        if (excludeId != null && m.Id == excludeId) continue;
        ClientConn c;
        if (clients.TryGetValue(m.Id, out c)) {
          SendWsFrame(c, 0x01, bytes);
        }
      }
    }

    private string Str(Dictionary<string, object> d, string key, string fb = "") {
      object v;
      if (d != null && d.TryGetValue(key, out v) && v != null) return v.ToString();
      return fb;
    }

    private int IntVal(Dictionary<string, object> d, string key, int fb = 0) {
      object v;
      if (d != null && d.TryGetValue(key, out v) && v != null) {
        try { return Convert.ToInt32(Math.Round(Convert.ToDouble(v))); } catch {}
      }
      return fb;
    }

    private double DblVal(Dictionary<string, object> d, string key, double fb = 0) {
      object v;
      if (d != null && d.TryGetValue(key, out v) && v != null) {
        try { return Convert.ToDouble(v); } catch {}
      }
      return fb;
    }

    private bool BoolVal(Dictionary<string, object> d, string key, bool fb = false) {
      object v;
      if (d != null && d.TryGetValue(key, out v) && v != null) {
        try { return Convert.ToBoolean(v); } catch {}
      }
      return fb;
    }

    private Dictionary<string, object> SanitizeStats(object raw) {
      var d = raw as Dictionary<string, object>;
      int t = Math.Max(1, Math.Min(10, IntVal(d, "trion", 5)));
      int a = Math.Max(1, Math.Min(10, IntVal(d, "attack", 5)));
      int m = Math.Max(1, Math.Min(10, IntVal(d, "mobility", 5)));
      int k = Math.Max(1, Math.Min(10, IntVal(d, "technique", 5)));
      int sum = t + a + m + k;
      while (sum > 20) {
        if (sum > 20 && a > 1) { a--; sum--; }
        if (sum > 20 && m > 1) { m--; sum--; }
        if (sum > 20 && t > 1) { t--; sum--; }
        if (sum > 20 && k > 1) { k--; sum--; }
      }
      return new Dictionary<string, object> {
        { "trion", t }, { "attack", a }, { "mobility", m }, { "technique", k }
      };
    }

    private Dictionary<string, object> SanitizeLoadout(object raw) {
      string[] fbMain = new[] { "kogetsu", "asteroid", "meteora", "ibis" };
      string[] fbSub  = new[] { "shield", "senku", "grasshopper", "bagworm" };
      var d = raw as Dictionary<string, object>;
      return new Dictionary<string, object> {
        { "main", SanitizeSlots(d != null && d.ContainsKey("main") ? d["main"] : null, fbMain) },
        { "sub",  SanitizeSlots(d != null && d.ContainsKey("sub")  ? d["sub"]  : null, fbSub) },
      };
    }

    private object[] SanitizeSlots(object raw, string[] fb) {
      var arr = raw as object[];
      var res = new object[4];
      for (int i = 0; i < 4; i++) {
        string val = (arr != null && arr.Length == 4 && arr[i] != null) ? arr[i].ToString() : fb[i];
        res[i] = val.Length <= 24 ? val : fb[i];
      }
      return res;
    }

    private string SanitizeName(string raw, string fb) {
      if (string.IsNullOrWhiteSpace(raw)) return fb;
      var sb = new StringBuilder();
      foreach (char c in raw.Trim()) {
        if (c == '<' || c == '>' || c == '&' || c == '"' || c == '\'') continue;
        sb.Append(c);
        if (sb.Length >= 16) break;
      }
      return sb.Length > 0 ? sb.ToString() : fb;
    }

    private int FormatTeamSize(string fmt) {
      if (fmt == "2v2") return 2;
      if (fmt == "3v3") return 3;
      return 1;
    }

    private string[] FormatTeams(string fmt) {
      if (fmt == "rank3") return new[] { "A", "B", "C" };
      if (fmt == "rank4") return new[] { "A", "B", "C", "D" };
      return new[] { "A", "B" };
    }

    private string NormalizeFormat(string fmt) {
      if (fmt == "2v2" || fmt == "3v3" || fmt == "rank3" || fmt == "rank4") return fmt;
      return "1v1";
    }

    private string ValidMap(string mapId) {
      if (mapId == "urban_city" || mapId == "shopping_mall" || mapId == "riverbank") return mapId;
      return "cyber_arena";
    }

    private string ValidWeather(string weatherId) {
      if (weatherId == "fog" || weatherId == "blackout") return weatherId;
      return "clear";
    }

    private string ValidCpuDifficulty(string diff) {
      if (diff == "easy" || diff == "hard") return diff;
      return "normal";
    }

    private string ValidCpuPreset(string preset) {
      if (preset == "allrounder" || preset == "attacker" || preset == "shooter" || preset == "sniper" || preset == "raygust" || preset == "custom") return preset;
      return "random";
    }

    private string CpuPresetLabel(string preset) {
      switch (preset) {
        case "allrounder": return "バランス型";
        case "attacker": return "アタッカー特化";
        case "shooter": return "シューター特化";
        case "sniper": return "スナイパー型";
        case "raygust": return "レイガスト突撃";
        case "custom": return "カスタム編成";
        default: return "ランダム";
      }
    }

    private Dictionary<string, object> DefaultCpuLoadout() {
      return new Dictionary<string, object> {
        { "main", new object[] { "kogetsu", "asteroid", "meteora", "shield" } },
        { "sub",  new object[] { "senku", "hound", "grasshopper", "bagworm" } },
      };
    }

    private bool IsKnownFormat(string fmt) {
      return fmt == "1v1" || fmt == "2v2" || fmt == "3v3" || fmt == "rank3" || fmt == "rank4";
    }

    private bool IsKnownMap(string mapId) {
      return mapId == "cyber_arena" || mapId == "urban_city" || mapId == "shopping_mall" || mapId == "riverbank";
    }

    private bool IsKnownWeather(string weatherId) {
      return weatherId == "clear" || weatherId == "fog" || weatherId == "blackout";
    }

    private bool IsKnownCpuDifficulty(string diff) {
      return diff == "easy" || diff == "normal" || diff == "hard";
    }

    private bool IsKnownCpuPreset(string preset) {
      return preset == "random" || preset == "allrounder" || preset == "attacker" || preset == "shooter" || preset == "sniper" || preset == "raygust" || preset == "custom";
    }

    private void RebalanceRoomMembersLocked(Room room) {
      var counts = new Dictionary<string, int>();
      foreach (string t in room.Teams) counts[t] = 0;

      var needReassign = new List<RoomMember>();
      foreach (var m in room.Members) {
        if (room.Teams.Contains(m.Team) && counts[m.Team] < room.TeamSize) {
          counts[m.Team]++;
        } else {
          needReassign.Add(m);
        }
      }
      foreach (var m in needReassign) {
        string bestTeam = room.Teams[0];
        int bestCount = int.MaxValue;
        foreach (string t in room.Teams) {
          if (counts[t] < room.TeamSize && counts[t] < bestCount) {
            bestCount = counts[t];
            bestTeam = t;
          }
        }
        m.Team = bestTeam;
        counts[bestTeam]++;
      }
    }

    private string GenerateRoomIdLocked() {
      for (int tries = 0; tries < 200; tries++) {
        var sb = new StringBuilder(4);
        for (int i = 0; i < 4; i++) sb.Append(RoomChars[rng.Next(RoomChars.Length)]);
        string id = sb.ToString();
        if (!rooms.ContainsKey(id)) return id;
      }
      return rng.Next(1000, 9999).ToString();
    }

    private Dictionary<string, object> SerializeRoom(Room room) {
      var members = new List<object>();
      foreach (var m in room.Members) {
        members.Add(new Dictionary<string, object> {
          { "id", m.Id },
          { "name", m.Name },
          { "team", m.Team },
          { "ready", m.Ready },
          { "isHost", m.Id == room.HostId },
          { "stats", m.Stats },
          { "loadout", m.Loadout },
        });
      }
      return new Dictionary<string, object> {
        { "roomId", room.Id },
        { "format", room.Format },
        { "teamSize", room.TeamSize },
        { "teams", room.Teams },
        { "isRankWar", room.IsRankWar },
        { "mapId", room.MapId },
        { "weatherId", room.WeatherId ?? "clear" },
        { "cpuDifficulty", room.CpuDifficulty ?? "normal" },
        { "cpuPreset", room.CpuPreset ?? "random" },
        { "cpuLoadout", room.CpuLoadout ?? DefaultCpuLoadout() },
        { "hostId", room.HostId },
        { "state", room.State },
        { "isQuickMatch", room.IsQuickMatch },
        { "members", members },
      };
    }

    private Room CreateRoomLocked(string format, string mapId, string weatherId, ClientConn host, bool isQuick, string cpuDifficulty = "normal", string cpuPreset = "random", object cpuLoadoutRaw = null) {
      string fmt = NormalizeFormat(format);
      int ts = FormatTeamSize(fmt);
      string[] teams = FormatTeams(fmt);
      string id = GenerateRoomIdLocked();
      var r = new Room {
        Id = id,
        Format = fmt,
        TeamSize = ts,
        Teams = teams,
        IsRankWar = (fmt == "rank3" || fmt == "rank4"),
        MapId = ValidMap(mapId),
        WeatherId = ValidWeather(weatherId),
        CpuDifficulty = ValidCpuDifficulty(cpuDifficulty),
        CpuPreset = ValidCpuPreset(cpuPreset),
        CpuLoadout = cpuLoadoutRaw != null ? SanitizeLoadout(cpuLoadoutRaw) : DefaultCpuLoadout(),
        HostId = host.Id,
        State = "lobby",
        IsQuickMatch = isQuick,
      };
      rooms[id] = r;
      return r;
    }

    private bool AddMemberLocked(Room room, ClientConn client, string name, Dictionary<string, object> stats, Dictionary<string, object> loadout) {
      string team = null;
      int bestCount = int.MaxValue;
      foreach (string t in room.Teams) {
        int cnt = room.Members.Count(x => x.Team == t);
        if (cnt < room.TeamSize && cnt < bestCount) {
          bestCount = cnt;
          team = t;
        }
      }
      if (team == null) return false;

      room.Members.Add(new RoomMember {
        Id = client.Id,
        Name = SanitizeName(name, "AGENT-" + client.Seq),
        Team = team,
        Ready = client.Id == room.HostId,
        Stats = stats,
        Loadout = loadout,
      });
      client.RoomId = room.Id;
      return true;
    }

    private void RemoveFromQuickQueuesLocked(string clientId) {
      foreach (var kv in quickQueues) {
        int removed = kv.Value.RemoveAll(q => q.ClientId == clientId);
        if (removed > 0) BroadcastQuickStatusLocked(kv.Key);
      }
    }

    private void BroadcastQuickStatusLocked(string format) {
      var q = quickQueues[format];
      int needed = FormatTeamSize(format) * FormatTeams(format).Length;
      foreach (var item in q) {
        ClientConn c;
        if (clients.TryGetValue(item.ClientId, out c)) {
          SendJson(c, new Dictionary<string, object> {
            { "type", "quick_status" },
            { "format", format },
            { "waitingCount", q.Count },
            { "neededCount", needed },
            { "canFillAi", format != "1v1" && q.Count >= 1 },
            { "waitedSec", (int)(DateTime.UtcNow - item.JoinedAt).TotalSeconds },
          });
        }
      }
    }

    private void TryLaunchQuickLocked(string format, bool forceAi) {
      var q = quickQueues[format];
      int needed = FormatTeamSize(format) * FormatTeams(format).Length;
      if (q.Count == 0) return;

      if (q.Count >= needed || (forceAi && format != "1v1" && q.Count >= 1)) {
        int take = Math.Min(q.Count, needed);
        var batch = q.GetRange(0, take);
        q.RemoveRange(0, take);

        ClientConn host;
        if (!clients.TryGetValue(batch[0].ClientId, out host)) return;
        var room = CreateRoomLocked(format, batch[0].MapId, batch[0].WeatherId, host, true);
        foreach (var item in batch) {
          ClientConn c;
          if (clients.TryGetValue(item.ClientId, out c)) {
            AddMemberLocked(room, c, item.Name, item.Stats, item.Loadout);
          }
        }
        BroadcastQuickStatusLocked(format);
        StartRoomMatchLocked(room);
      }
    }

    private void TickQuickQueues() {
      lock (sync) {
        foreach (var fmt in new[] { "2v2", "3v3", "rank3", "rank4" }) {
          var q = quickQueues[fmt];
          if (q.Count >= 2 && (DateTime.UtcNow - q[0].JoinedAt).TotalSeconds >= 15) {
            TryLaunchQuickLocked(fmt, true);
          } else if (q.Count > 0) {
            BroadcastQuickStatusLocked(fmt);
          }
        }
      }
    }

    private void LeaveRoomLocked(ClientConn client) {
      if (string.IsNullOrEmpty(client.RoomId)) return;
      Room room;
      if (!rooms.TryGetValue(client.RoomId, out room)) {
        client.RoomId = null;
        return;
      }
      client.RoomId = null;

      var removed = room.Members.FirstOrDefault(m => m.Id == client.Id);
      if (removed != null) room.Members.Remove(removed);

      if (room.Members.Count == 0) {
        rooms.Remove(room.Id);
        return;
      }

      bool hostChanged = false;
      if (room.HostId == client.Id) {
        room.HostId = room.Members[0].Id;
        room.Members[0].Ready = true;
        hostChanged = true;
      }

      if (room.State == "playing" && room.Match != null && removed != null) {
        MatchFighter f;
        if (room.Match.Fighters.TryGetValue(client.Id, out f) && f.Alive) {
          f.Alive = false;
          f.Trion = 0;
          BroadcastRoomLocked(room, new Dictionary<string, object> {
            { "type", "player_disconnected" },
            { "fighterId", client.Id },
            { "name", removed.Name },
            { "newHostId", room.HostId },
            { "hostChanged", hostChanged },
          });
          CheckMatchWinLocked(room);
        } else if (hostChanged) {
          BroadcastRoomLocked(room, new Dictionary<string, object> {
            { "type", "host_changed" },
            { "newHostId", room.HostId },
          });
        }
      } else {
        BroadcastRoomLocked(room, new Dictionary<string, object> {
          { "type", "room_update" },
          { "room", SerializeRoom(room) },
          { "notice", removed != null ? removed.Name + " が退出しました" : null },
        });
      }
    }

    private Dictionary<string, object> AiStats(string role) {
      if (role == "attacker") return new Dictionary<string, object> { { "trion", 4 }, { "attack", 7 }, { "mobility", 6 }, { "technique", 3 } };
      if (role == "shooter")  return new Dictionary<string, object> { { "trion", 7 }, { "attack", 5 }, { "mobility", 3 }, { "technique", 5 } };
      if (role == "sniper")   return new Dictionary<string, object> { { "trion", 5 }, { "attack", 7 }, { "mobility", 4 }, { "technique", 4 } };
      if (role == "raygust")  return new Dictionary<string, object> { { "trion", 7 }, { "attack", 5 }, { "mobility", 4 }, { "technique", 4 } };
      return new Dictionary<string, object> { { "trion", 5 }, { "attack", 5 }, { "mobility", 5 }, { "technique", 5 } };
    }

    private Dictionary<string, object> AiLoadout(string role) {
      if (role == "attacker") return new Dictionary<string, object> {
        { "main", new object[] { "kogetsu", "scorpion", "shield", "none" } },
        { "sub",  new object[] { "senku", "scorpion", "shield", "bagworm" } },
      };
      if (role == "shooter") return new Dictionary<string, object> {
        { "main", new object[] { "asteroid", "viper", "shield", "none" } },
        { "sub",  new object[] { "hound", "shield", "bagworm", "asteroid" } },
      };
      if (role == "sniper") return new Dictionary<string, object> {
        { "main", new object[] { "ibis", "egret", "asteroid", "shield" } },
        { "sub",  new object[] { "bagworm", "shield", "grasshopper", "none" } },
      };
      if (role == "raygust") return new Dictionary<string, object> {
        { "main", new object[] { "raygust", "asteroid", "shield", "none" } },
        { "sub",  new object[] { "thruster", "shield", "bagworm", "none" } },
      };
      return new Dictionary<string, object> {
        { "main", new object[] { "kogetsu", "asteroid", "shield", "none" } },
        { "sub",  new object[] { "lead_bullet", "shield", "hound", "bagworm" } },
      };
    }

    private string AiTag(string role) {
      if (role == "attacker") return "近接";
      if (role == "shooter")  return "射手";
      if (role == "sniper")   return "狙撃";
      if (role == "raygust")  return "突撃";
      return "万能";
    }

    private void StartRoomMatchLocked(Room room) {
      if (room.State == "playing") return;
      var match = new MatchState { StartedAt = DateTime.UtcNow };
      var list = new List<object>();
      string[] aiPool = new[] { "attacker", "shooter", "allrounder", "sniper", "raygust" };
      string chosenPreset = ValidCpuPreset(room.CpuPreset);

      for (int tIdx = 0; tIdx < room.Teams.Length; tIdx++) {
        string team = room.Teams[tIdx];
        int slot = 0;
        foreach (var m in room.Members.Where(x => x.Team == team)) {
          int maxT = 155 + IntVal(m.Stats, "trion", 5) * 15;
          var f = new MatchFighter {
            Id = m.Id, Name = m.Name, Team = team, Slot = slot, IsAI = false, Role = "player",
            Stats = m.Stats, Loadout = m.Loadout, MaxTrion = maxT, Trion = maxT, Alive = true
          };
          match.Fighters[f.Id] = f;
          list.Add(SerializeFighter(f));
          slot++;
        }
        while (slot < room.TeamSize) {
          bool isCustomCpu = (chosenPreset == "custom" && room.CpuLoadout != null);
          string role = isCustomCpu
            ? "custom"
            : (chosenPreset != "random"
              ? chosenPreset
              : aiPool[(slot + tIdx + rng.Next(aiPool.Length)) % aiPool.Length]);
          var st = isCustomCpu
            ? new Dictionary<string, object> { { "trion", 5 }, { "attack", 5 }, { "mobility", 5 }, { "technique", 5 } }
            : AiStats(role);
          var lo = isCustomCpu ? room.CpuLoadout : AiLoadout(role);
          int maxT = 155 + IntVal(st, "trion", 5) * 15;
          string tag = isCustomCpu ? "カスタム" : AiTag(role);
          var f = new MatchFighter {
            Id = "ai_" + team + "_" + slot,
            Name = "CPU-" + team + (slot + 1) + " [" + tag + "]",
            Team = team, Slot = slot, IsAI = true, Role = role,
            Stats = st, Loadout = lo, MaxTrion = maxT, Trion = maxT, Alive = true
          };
          match.Fighters[f.Id] = f;
          list.Add(SerializeFighter(f));
          slot++;
        }
      }

      room.State = "playing";
      room.Match = match;

      BroadcastRoomLocked(room, new Dictionary<string, object> {
        { "type", "match_start" },
        { "roomId", room.Id },
        { "format", room.Format },
        { "teamSize", room.TeamSize },
        { "teams", room.Teams },
        { "isRankWar", room.IsRankWar },
        { "mapId", room.MapId },
        { "weatherId", room.WeatherId ?? "clear" },
        { "cpuDifficulty", room.CpuDifficulty ?? "normal" },
        { "cpuPreset", room.CpuPreset ?? "random" },
        { "hostId", room.HostId },
        { "fighters", list },
      });
    }

    private Dictionary<string, object> SerializeFighter(MatchFighter f) {
      return new Dictionary<string, object> {
        { "id", f.Id }, { "name", f.Name }, { "team", f.Team }, { "slot", f.Slot },
        { "isAI", f.IsAI }, { "role", f.Role }, { "stats", f.Stats }, { "loadout", f.Loadout },
        { "maxTrion", f.MaxTrion }, { "trion", f.Trion }, { "alive", f.Alive },
        { "kills", f.Kills }, { "damageDealt", f.DamageDealt },
      };
    }

    private void CheckMatchWinLocked(Room room) {
      if (room.Match == null || room.Match.Ended) return;
      var aliveByTeam = new Dictionary<string, int>();
      foreach (string t in room.Teams) aliveByTeam[t] = 0;
      foreach (var f in room.Match.Fighters.Values) {
        if (f.Alive && aliveByTeam.ContainsKey(f.Team)) aliveByTeam[f.Team]++;
      }
      var surviving = room.Teams.Where(t => aliveByTeam[t] > 0).ToList();
      if (surviving.Count <= 1) {
        room.Match.Ended = true;
        room.State = "ended";
        string survivor = surviving.Count > 0 ? surviving[0] : room.Teams[0];
        double elapsed = Math.Max(1.0, (DateTime.UtcNow - room.Match.StartedAt).TotalSeconds);

        var scoreObjs = new List<Dictionary<string, object>>();
        foreach (string t in room.Teams) {
          var mems = room.Match.Fighters.Values.Where(f => f.Team == t).ToList();
          int kills = mems.Sum(f => f.Kills);
          int dmg = mems.Sum(f => f.DamageDealt);
          bool surv = aliveByTeam[t] > 0;
          int bonus = (room.IsRankWar && surv) ? 2 : 0;
          scoreObjs.Add(new Dictionary<string, object> {
            { "team", t }, { "kills", kills }, { "survivalBonus", bonus },
            { "points", kills + bonus }, { "survived", surv }, { "damage", dmg },
          });
        }
        scoreObjs.Sort((a, b) => {
          if (room.IsRankWar) {
            int dp = Convert.ToInt32(b["points"]) - Convert.ToInt32(a["points"]);
            if (dp != 0) return dp;
            int ds = (Convert.ToBoolean(b["survived"]) ? 1 : 0) - (Convert.ToBoolean(a["survived"]) ? 1 : 0);
            if (ds != 0) return ds;
            return Convert.ToInt32(b["damage"]) - Convert.ToInt32(a["damage"]);
          }
          return (Convert.ToBoolean(b["survived"]) ? 1 : 0) - (Convert.ToBoolean(a["survived"]) ? 1 : 0);
        });

        string winner = room.IsRankWar ? scoreObjs[0]["team"].ToString() : survivor;
        var board = new List<object>();
        foreach (var f in room.Match.Fighters.Values) {
          board.Add(new Dictionary<string, object> {
            { "id", f.Id }, { "name", f.Name }, { "team", f.Team }, { "isAI", f.IsAI },
            { "alive", f.Alive }, { "kills", f.Kills }, { "damageDealt", f.DamageDealt },
            { "trion", f.Trion }, { "maxTrion", f.MaxTrion },
          });
        }
        BroadcastRoomLocked(room, new Dictionary<string, object> {
          { "type", "match_over" },
          { "winnerTeam", winner },
          { "isRankWar", room.IsRankWar },
          { "squadScores", scoreObjs.Cast<object>().ToList() },
          { "elapsedSec", elapsed },
          { "scoreboard", board },
        });
      }
    }

    private void ProcessClientMessage(ClientConn client, string rawText) {
      Dictionary<string, object> msg;
      try {
        msg = NewJson().DeserializeObject(rawText) as Dictionary<string, object>;
      } catch {
        return;
      }
      if (msg == null) return;
      string type = Str(msg, "type");
      if (string.IsNullOrEmpty(type)) return;

      lock (sync) {
        switch (type) {
          case "ping":
            SendJson(client, new Dictionary<string, object> { { "type", "pong" }, { "t", msg.ContainsKey("t") ? msg["t"] : 0 } });
            break;

          case "create_room": {
            RemoveFromQuickQueuesLocked(client.Id);
            LeaveRoomLocked(client);
            var room = CreateRoomLocked(
              Str(msg, "format", "1v1"),
              Str(msg, "mapId", "cyber_arena"),
              Str(msg, "weatherId", "clear"),
              client,
              false,
              Str(msg, "cpuDifficulty", "normal"),
              Str(msg, "cpuPreset", "random"),
              msg.ContainsKey("cpuLoadout") ? msg["cpuLoadout"] : null
            );
            AddMemberLocked(room, client, Str(msg, "name"), SanitizeStats(msg.ContainsKey("stats") ? msg["stats"] : null), SanitizeLoadout(msg.ContainsKey("loadout") ? msg["loadout"] : null));
            SendJson(client, new Dictionary<string, object> { { "type", "room_joined" }, { "room", SerializeRoom(room) } });
            break;
          }

          case "join_room": {
            RemoveFromQuickQueuesLocked(client.Id);
            LeaveRoomLocked(client);
            string code = Str(msg, "roomId").Trim().ToUpperInvariant();
            Room room;
            if (!rooms.TryGetValue(code, out room)) {
              SendJson(client, new Dictionary<string, object> { { "type", "error" }, { "message", "ルーム「" + code + "」が見つかりません。" } });
              break;
            }
            if (room.State == "playing") {
              SendJson(client, new Dictionary<string, object> { { "type", "error" }, { "message", "このルームはすでに対戦中です。" } });
              break;
            }
            if (room.Members.Count >= room.TeamSize * room.Teams.Length) {
              SendJson(client, new Dictionary<string, object> { { "type", "error" }, { "message", "このルームは満員です。" } });
              break;
            }
            AddMemberLocked(room, client, Str(msg, "name"), SanitizeStats(msg.ContainsKey("stats") ? msg["stats"] : null), SanitizeLoadout(msg.ContainsKey("loadout") ? msg["loadout"] : null));
            SendJson(client, new Dictionary<string, object> { { "type", "room_joined" }, { "room", SerializeRoom(room) } });
            BroadcastRoomLocked(room, new Dictionary<string, object> {
              { "type", "room_update" },
              { "room", SerializeRoom(room) },
              { "notice", room.Members[room.Members.Count - 1].Name + " が参加しました！" },
            }, client.Id);
            break;
          }

          case "leave_room":
            RemoveFromQuickQueuesLocked(client.Id);
            LeaveRoomLocked(client);
            SendJson(client, new Dictionary<string, object> { { "type", "left_room" } });
            break;

          case "quick_match": {
            RemoveFromQuickQueuesLocked(client.Id);
            LeaveRoomLocked(client);
            string fmt = NormalizeFormat(Str(msg, "format", "1v1"));
            quickQueues[fmt].Add(new QuickItem {
              ClientId = client.Id,
              Name = SanitizeName(Str(msg, "name"), "AGENT-" + client.Seq),
              MapId = ValidMap(Str(msg, "mapId")),
              WeatherId = ValidWeather(Str(msg, "weatherId")),
              Stats = SanitizeStats(msg.ContainsKey("stats") ? msg["stats"] : null),
              Loadout = SanitizeLoadout(msg.ContainsKey("loadout") ? msg["loadout"] : null),
              JoinedAt = DateTime.UtcNow,
            });
            BroadcastQuickStatusLocked(fmt);
            TryLaunchQuickLocked(fmt, false);
            break;
          }

          case "quick_force_start":
            foreach (var fmt in new[] { "2v2", "3v3", "rank3", "rank4" }) {
              if (quickQueues[fmt].Any(q => q.ClientId == client.Id)) {
                TryLaunchQuickLocked(fmt, true);
                break;
              }
            }
            break;

          case "cancel_quick":
            RemoveFromQuickQueuesLocked(client.Id);
            SendJson(client, new Dictionary<string, object> { { "type", "quick_cancelled" } });
            break;

          case "update_profile": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State == "playing") break;
            var m = room.Members.FirstOrDefault(x => x.Id == client.Id);
            if (m == null) break;
            if (msg.ContainsKey("name")) m.Name = SanitizeName(Str(msg, "name"), m.Name);
            if (msg.ContainsKey("stats")) m.Stats = SanitizeStats(msg["stats"]);
            if (msg.ContainsKey("loadout")) m.Loadout = SanitizeLoadout(msg["loadout"]);
            BroadcastRoomLocked(room, new Dictionary<string, object> { { "type", "room_update" }, { "room", SerializeRoom(room) } });
            break;
          }

          case "switch_team": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State != "lobby") break;
            var m = room.Members.FirstOrDefault(x => x.Id == client.Id);
            if (m == null) break;
            string reqTeam = Str(msg, "team");
            string target = room.Teams.Contains(reqTeam) ? reqTeam : room.Teams[0];
            if (m.Team != target && room.Members.Count(x => x.Team == target) < room.TeamSize) {
              m.Team = target;
              BroadcastRoomLocked(room, new Dictionary<string, object> { { "type", "room_update" }, { "room", SerializeRoom(room) } });
            }
            break;
          }

          case "set_map": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State != "lobby" || room.HostId != client.Id) break;
            room.MapId = ValidMap(Str(msg, "mapId"));
            BroadcastRoomLocked(room, new Dictionary<string, object> { { "type", "room_update" }, { "room", SerializeRoom(room) } });
            break;
          }

          case "set_weather": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State != "lobby" || room.HostId != client.Id) break;
            room.WeatherId = ValidWeather(Str(msg, "weatherId"));
            BroadcastRoomLocked(room, new Dictionary<string, object> { { "type", "room_update" }, { "room", SerializeRoom(room) } });
            break;
          }

          case "update_room_settings": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State != "lobby" || room.HostId != client.Id) break;
            bool changed = false;
            var changes = new List<string>();

            string nextFmt = Str(msg, "format");
            if (!string.IsNullOrEmpty(nextFmt) && IsKnownFormat(nextFmt) && nextFmt != room.Format) {
              int nextTs = FormatTeamSize(nextFmt);
              string[] nextTeams = FormatTeams(nextFmt);
              int maxSlots = nextTs * nextTeams.Length;
              if (room.Members.Count > maxSlots) {
                SendJson(client, new Dictionary<string, object> {
                  { "type", "error" },
                  { "message", "現在の参加人数（" + room.Members.Count + "人）が選択ルールの上限（" + maxSlots + "人）を超えています。" },
                });
                SendJson(client, new Dictionary<string, object> { { "type", "room_update" }, { "room", SerializeRoom(room) } });
                break;
              }
              room.Format = nextFmt;
              room.TeamSize = nextTs;
              room.Teams = nextTeams;
              room.IsRankWar = (nextFmt == "rank3" || nextFmt == "rank4");
              RebalanceRoomMembersLocked(room);
              changed = true;
              string fmtLabel = nextFmt == "rank3" ? "B級ランク3部隊" : nextFmt == "rank4" ? "B級ランク4部隊" : nextFmt.ToUpperInvariant();
              changes.Add("ルール→" + fmtLabel);
            }

            string nextMap = Str(msg, "mapId");
            if (!string.IsNullOrEmpty(nextMap) && IsKnownMap(nextMap) && nextMap != room.MapId) {
              room.MapId = nextMap;
              changed = true;
              changes.Add("ステージ変更");
            }

            string nextWeather = Str(msg, "weatherId");
            if (!string.IsNullOrEmpty(nextWeather) && IsKnownWeather(nextWeather) && nextWeather != (room.WeatherId ?? "clear")) {
              room.WeatherId = nextWeather;
              changed = true;
              changes.Add("天候変更");
            }

            string nextDiff = Str(msg, "cpuDifficulty");
            if (!string.IsNullOrEmpty(nextDiff) && IsKnownCpuDifficulty(nextDiff) && nextDiff != (room.CpuDifficulty ?? "normal")) {
              room.CpuDifficulty = nextDiff;
              changed = true;
              string dLabel = nextDiff == "easy" ? "LV.1" : nextDiff == "hard" ? "LV.3" : "LV.2";
              changes.Add("CPU強さ→" + dLabel);
            }

            string nextPreset = Str(msg, "cpuPreset");
            if (!string.IsNullOrEmpty(nextPreset) && IsKnownCpuPreset(nextPreset) && nextPreset != (room.CpuPreset ?? "random")) {
              room.CpuPreset = nextPreset;
              changed = true;
              changes.Add("CPU装備→" + CpuPresetLabel(nextPreset));
            }

            if (msg.ContainsKey("cpuLoadout") && msg["cpuLoadout"] != null) {
              room.CpuLoadout = SanitizeLoadout(msg["cpuLoadout"]);
              changed = true;
              if (!changes.Any(c => c.StartsWith("CPU装備"))) {
                changes.Add("CPUカスタム編成更新");
              }
            }

            if (changed) {
              BroadcastRoomLocked(room, new Dictionary<string, object> {
                { "type", "room_update" },
                { "room", SerializeRoom(room) },
                { "notice", "ホストがルーム設定を変更しました（" + string.Join(" / ", changes) + "）" },
              });
            }
            break;
          }

          case "set_ready": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State != "lobby") break;
            var m = room.Members.FirstOrDefault(x => x.Id == client.Id);
            if (m == null) break;
            m.Ready = BoolVal(msg, "ready");
            BroadcastRoomLocked(room, new Dictionary<string, object> { { "type", "room_update" }, { "room", SerializeRoom(room) } });
            break;
          }

          case "start_match": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State != "lobby" || room.HostId != client.Id) break;
            if (room.Format == "1v1" && room.Members.Count < 2) {
              SendJson(client, new Dictionary<string, object> { { "type", "error" }, { "message", "1vs1対戦は2人揃ってから開始してください。" } });
              break;
            }
            if (room.Members.Any(m => m.Id != room.HostId && !m.Ready)) {
              SendJson(client, new Dictionary<string, object> { { "type", "error" }, { "message", "未準備のプレイヤーがいます（全員READYで開始可能）。" } });
              break;
            }
            StartRoomMatchLocked(room);
            break;
          }

          case "return_lobby": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room)) break;
            if (room.State == "ended") {
              room.State = "lobby";
              room.Match = null;
              foreach (var m in room.Members) m.Ready = (m.Id == room.HostId);
            }
            BroadcastRoomLocked(room, new Dictionary<string, object> { { "type", "room_update" }, { "room", SerializeRoom(room) } });
            break;
          }

          case "state": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State != "playing") break;
            msg["id"] = client.Id;
            BroadcastRoomLocked(room, msg, client.Id);
            break;
          }

          case "ai_states": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State != "playing" || room.HostId != client.Id) break;
            BroadcastRoomLocked(room, msg, client.Id);
            break;
          }

          case "action": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State != "playing") break;
            if (!msg.ContainsKey("actorId") || msg["actorId"] == null) msg["actorId"] = client.Id;
            BroadcastRoomLocked(room, msg, client.Id);
            break;
          }

          case "damage_report": {
            Room room;
            if (string.IsNullOrEmpty(client.RoomId) || !rooms.TryGetValue(client.RoomId, out room) || room.State != "playing" || room.Match == null || room.Match.Ended) break;
            string targetId = Str(msg, "targetId");
            string attackerId = Str(msg, "attackerId");
            MatchFighter target, attacker = null;
            if (!room.Match.Fighters.TryGetValue(targetId, out target) || !target.Alive) break;
            room.Match.Fighters.TryGetValue(attackerId, out attacker);

            bool validSender = (attackerId == client.Id) || (attacker != null && attacker.IsAI && room.HostId == client.Id) || (targetId == client.Id);
            if (!validSender) break;

            int rawApplied = Math.Max(0, Math.Min(250, IntVal(msg, "applied", 0)));
            int applied = Math.Min(target.Trion, rawApplied);
            target.Trion = Math.Max(0, target.Trion - applied);
            target.DamageTaken += applied;

            if (attacker != null && attacker.Id != target.Id) {
              attacker.DamageDealt += applied;
            }

            bool bailedOut = false;
            if (target.Trion <= 0 && target.Alive) {
              target.Alive = false;
              bailedOut = true;
              if (attacker != null && attacker.Id != target.Id) attacker.Kills += 1;
            }

            BroadcastRoomLocked(room, new Dictionary<string, object> {
              { "type", "damage_event" },
              { "attackerId", attackerId },
              { "targetId", targetId },
              { "applied", applied },
              { "blocked", BoolVal(msg, "blocked") },
              { "shieldHp", Math.Max(0.0, DblVal(msg, "shieldHp", 0)) },
              { "shieldBroken", BoolVal(msg, "shieldBroken") },
              { "hitPos", msg.ContainsKey("hitPos") ? msg["hitPos"] : null },
              { "trion", target.Trion },
              { "alive", target.Alive },
              { "bailedOut", bailedOut },
              { "attackerKills", attacker != null ? attacker.Kills : 0 },
              { "attackerDamageDealt", attacker != null ? attacker.DamageDealt : 0 },
            });

            if (bailedOut) CheckMatchWinLocked(room);
            break;
          }
        }
      }
    }
  }
}
'@

Add-Type -TypeDefinition $CSharpCode -ReferencedAssemblies @("System.Web.Extensions")
$Server = New-Object BorderTriggerServer.PvPServer($Root, $Port)
try {
  $Server.Start()
} finally {
  $Server.Stop()
}
