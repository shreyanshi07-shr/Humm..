// humm.. search: every artist and music video on YouTube (needs YT_API_KEY in Vercel), plus free full songs from Audius.
// Results are cached for a day so the free YouTube quota (about 100 searches a day) goes much further.
const dec = s => String(s || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
const cleanArtist = s => dec(s).replace(/ - Topic$/, '').replace(/VEVO$/i, '').trim();

module.exports = async (req, res) => {
  const q = String((req.query && req.query.q) || '').trim().slice(0, 100);
  const page = String((req.query && req.query.page) || '').slice(0, 100);
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'public, s-maxage=86400, stale-while-revalidate=604800');
  if (!q) return res.end(JSON.stringify({ results: [] }));
  const enc = encodeURIComponent(q), au = [], yt = [], key = process.env.YT_API_KEY;
  let next = '', ytError = '';
  await Promise.all([
    page ? null : withTimeout(fetch(`https://api.audius.co/v1/tracks/search?query=${enc}&app_name=humm&limit=20`).then(r => r.json()).then(j => {
      (j.data || []).filter(t => t && t.id && t.is_streamable !== false && (t.duration || 0) >= 40).slice(0, 10).forEach(t => au.push({
        id: 'au:' + t.id, title: t.title || 'Untitled', artist: (t.user && t.user.name) || '',
        thumb: (t.artwork && (t.artwork['480x480'] || t.artwork['150x150'])) || '', secs: t.duration || 0
      }));
    }).catch(() => {}), 6000),
    key ? withTimeout(fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=25&safeSearch=none&regionCode=IN&relevanceLanguage=en&q=${enc}${page ? '&pageToken=' + encodeURIComponent(page) : ''}&key=${key}`).then(r => r.json()).then(j => {
      if (j.error) { ytError = (j.error.errors && j.error.errors[0] && j.error.errors[0].reason) || j.error.message || 'error'; return; }
      next = j.nextPageToken || '';
      (j.items || []).forEach(x => { if (x.id && x.id.videoId) yt.push({
        id: x.id.videoId, title: dec(x.snippet.title), artist: cleanArtist(x.snippet.channelTitle), channel: x.snippet.channelId || '',
        thumb: (x.snippet.thumbnails && (x.snippet.thumbnails.high || x.snippet.thumbnails.medium || x.snippet.thumbnails.default) || {}).url || `https://i.ytimg.com/vi/${x.id.videoId}/hqdefault.jpg`
      }); });
    }).catch(e => { ytError = 'network'; }), 7000) : null
  ]);
  // artists that show up in the results, most frequent first
  const count = {};
  yt.forEach(v => { if (v.artist) count[v.artist] = (count[v.artist] || 0) + 1; });
  const artists = Object.keys(count).sort((a, b) => count[b] - count[a]).slice(0, 8);
  if (ytError) res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify({ results: [...yt, ...au], artists, next, youtube: !!key && !ytError, ytError: key ? ytError : 'no_key' }));
};
