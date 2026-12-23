// LampaUA 1.0.0 | Standalone ES5 source for Lampa / Media Station X.
// Direct, anonymous requests. No remote script execution or persistent stream URLs.
(function (w) {
    'use strict';
    var NAME = 'LampaUA', VERSION = '1.0.0', HOST = 'https://api.kinogram.best/embed/';
    var L, $, active = null, retries = 0;
    var ownScript = (document.currentScript && document.currentScript.src || '').split('?')[0];
    var mark = '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">' +
        '<path fill="#449bff" d="M4 4a2 2 0 0 1 3-2l23 14H4z"/>' +
        '<path fill="#ffda56" d="M4 16h26L7 30a2 2 0 0 1-3-2z"/></svg>';

    function clean(s) {
        return String(s == null ? '' : s).replace(/[<>{}#\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 130);
    }
    function media(u, kind) {
        if (typeof u !== 'string' || u.length > 8192 || /[\x00-\x20"'<>\\]/.test(u)) return '';
        var hit = /^https:\/\/([a-z0-9.-]+\.[a-z]{2,})\/([^?#]*)/i.exec(u);
        if (!hit || /\.(local|internal|home|localhost)$/i.test(hit[1])) return '';
        return kind.test(hit[2]) ? u : '';
    }
    // Only parse data literals. The surrounding JS (trackers, functions etc.) is never run.
    function value(text, name) {
        var m = new RegExp('(?:^|[,{\\s])["\\x27]?' + name + '["\\x27]?\\s*:\\s*').exec(text);
        if (!m) return null;
        var start = m.index + m[0].length, left = text.charAt(start), level = 0, q = '', i, c;
        if (left !== '[' && left !== '{' && left !== '"' && left !== "'") return null;
        for (i = start; i < text.length; i++) {
            c = text.charAt(i);
            if (q) {
                if (c === '\\') i++;
                else if (c === q) {
                    q = '';
                    if (!level) break;
                }
            } else if (c === '"' || c === "'") q = c;
            else if (c === '[' || c === '{') level++;
            else if ((c === ']' || c === '}') && --level === 0) break;
        }
        if (i === text.length) return null;
        var s = text.substring(start, i + 1);
        if (left === '{') return s;
        if (left === "'") return s.slice(1, -1).replace(/\\\//g, '/');
        try { return JSON.parse(s); } catch (err) { return null; }
    }
    function item(raw, season) {
        if (!raw || raw.blocked) return null;
        var hls = media(raw.hls, /\.m3u8$/i);
        var dash = media(raw.dash, /\.mpd$/i) || media(raw.dasha, /\.mpd$/i);
        if (!hls && !dash) return null;
        var names = raw.audio && raw.audio.names;
        return {
            season: season, no: Math.max(0, parseInt(raw.episode, 10) || 0),
            duration: Math.round(Number(raw.duration) || 0),
            hls: hls, dash: dash,
            // Keep every index, even an unnamed channel. Stream numbers must not shift.
            tracks: (Array.isArray(names) ? names : []).map(function (n) {
                n = clean(n);
                return n.toLowerCase() === 'delete' ? '' : n;
            }),
            subs: (Array.isArray(raw.cc) ? raw.cc : []).map(function (s) {
                return {url: media(s && s.url, /\.(?:srt|vtt|ass|ttml)$/i), label: clean(s && s.name) || 'Субтитры'};
            }).filter(function (s) { return !!s.url; })
        };
    }
    function catalogue(html) {
        var m = /\bmakePlayer\s*\(\s*\{/.exec(html);
        if (!m || html.length > 7500000) return [];
        var opts = html.slice(m.index + m[0].length - 1).split('</script>')[0];
        if (/^\{\s*["']?blocked["']?\s*:\s*true\b/.test(opts)) return [];
        var seasons = value(value(opts, 'playlist') || '', 'seasons'), result = [];
        if (Array.isArray(seasons)) {
            seasons.forEach(function (s) {
                if (!s || s.blocked || !Array.isArray(s.episodes) || !/^\d+$/.test(String(s.season))) return;
                var rows = s.episodes.map(function (ep) { return item(ep, +s.season); })
                    .filter(Boolean).sort(function (a, b) { return a.no - b.no; });
                if (rows.length) result.push({no: +s.season, rows: rows});
            });
            result.sort(function (a, b) { return a.no - b.no; });
        } else {
            var source = value(opts, 'source');
            if (!source) return [];
            var film = item({
                hls: value(source, 'hls'), dash: value(source, 'dash'), dasha: value(source, 'dasha'),
                audio: {names: value(value(source, 'audio') || '', 'names')}, cc: value(source, 'cc')
            }, null);
            if (film) result.push({no: null, rows: [film]});
        }
        return result;
    }

    function read(key, fallback) {
        try { return L.Storage.get('lampaua_' + key, fallback); } catch (err) { return fallback; }
    }
    function save(key, data) {
        try { L.Storage.set('lampaua_' + key, data); } catch (err) {}
    }
    function getIds(card, done) {
        var imdb = card.imdb_id || (card.external_ids || {}).imdb_id || '';
        var kp = card.kinopoisk_id || card.kp_id || '';
        var paths = [];
        function complete(v) {
            if (/^tt\d{5,12}$/.test(v)) paths.push('imdb/' + v);
            if (/^\d{1,12}$/.test(kp)) paths.push('kp/' + kp);
            done(paths);
        }
        if (/^tt\d{5,12}$/.test(imdb)) return complete(imdb);
        var tmdb = L.Api && L.Api.sources && L.Api.sources.tmdb;
        if (!tmdb || !tmdb.external_imdb_id || !card.id || (card.source && !/^(tmdb|cub)$/.test(card.source))) return complete('');
        var fired = false, idTimer = w.setTimeout(function () { finish(''); }, 9000);
        function finish(v) {
            if (!fired) {
                fired = true;
                w.clearTimeout(idTimer);
                complete(v);
            }
        }
        try {
            tmdb.external_imdb_id({type: card.name || card.original_name || card.first_air_date ? 'tv' : 'movie', id: card.id}, finish);
        } catch (err) { finish(''); }
    }

    function cancel(s) {
        s.epoch++;
        if (s.timer) w.clearTimeout(s.timer);
        if (s.xhr) { var old = s.xhr; s.xhr = null; old.abort(); }
    }
    function fetchList(s) {
        cancel(s);
        var epoch = s.epoch, step = 0;
        function valid() { return active === s && epoch === s.epoch; }
        busy(s, 'Получаю список серий и озвучек…');
        getIds(s.movie, function (paths) {
            if (!valid()) return;
            if (!paths.length) return failure(s, 'Нет ID фильма', 'Открой карточку через каталог TMDB и повтори поиск.');
            function next() {
                if (!valid()) return;
                var path = paths[step % paths.length], xhr = new w.XMLHttpRequest();
                s.xhr = xhr;
                step++;
                function ended(code) {
                    if (!valid() || s.xhr !== xhr) return;
                    s.xhr = null;
                    if (code === 200) {
                        var list = [];
                        try { list = catalogue(xhr.responseText); } catch (ignore) {}
                        if (list.length) {
                            s.list = list;
                            s.received = Date.now();
                            return prepare(s);
                        }
                        code = 'format';
                    }
                    var soft = [0, 408, 422, 500, 502, 503, 504, 'timeout'].indexOf(code) >= 0;
                    if ((step < paths.length && (code === 404 || code === 'format' || soft)) ||
                            (soft && step < 2)) {
                        s.body.find('.lua-wait').text('Повторяю запрос…');
                        s.timer = w.setTimeout(next, 900);
                        return;
                    }
                    var reason = code === 'format' ? 'Нет доступных серий или изменился формат ответа.' :
                        code === 'timeout' ? 'Сервер не ответил за 14 секунд.' :
                        code === 0 ? 'Браузер не получил ответ. Возможна ошибка сети или CORS.' :
                        code === 404 ? 'Этой карточки нет у источника.' :
                        code === 422 ? 'Источник не выдал данные. Можно повторить запрос позже.' :
                        'Источник не ответил на запрос.';
                    failure(s, typeof code === 'number' && code ? 'HTTP ' + code : 'Нет данных', reason);
                }
                xhr.onload = function () { ended(xhr.status); };
                xhr.onerror = function () { ended(0); };
                xhr.ontimeout = function () { ended('timeout'); };
                try {
                    xhr.open('GET', HOST + path, true);
                    xhr.timeout = 14000;
                    xhr.send();
                } catch (err) { ended(0); }
            }
            next();
        });
    }

    // Render inside Lampa's modal so its remote, keyboard and Back stack stay active.
    function style() {
        if (document.getElementById('lampaua-css')) return;
        $('<style id="lampaua-css"></style>').text([
            '.lua1{color:#f6f8ff;text-align:left;padding:.35em .45em .6em;line-height:1.25}',
            '.lua1 *{box-sizing:border-box}',
            '.lua1 .lua-head,.lua1 .lua-options,.lua1 .lua-episodes{display:flex;align-items:center}',
            '.lua1 .lua-head{font-size:1.12em;color:#c8daf6;font-weight:600}',
            '.lua1 .lua-logo{display:flex;margin-right:.55em}.lua1 .lua-logo svg{width:1.15em;height:1.15em}',
            '.lua1 .lua-meta{margin-left:auto;font-weight:400;font-size:.85em;color:#a9b9cc}',
            '.lua1 .lua-name{font-size:1.9em;font-weight:600;margin:.36em 0 .75em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
            '.lua1 .lua-options{margin:0 -.28em 1.4em}',
            '.lua1 .lua-box{background:rgba(171,198,232,.12);border-radius:.6em;padding:.82em 1em;cursor:pointer;min-width:0}',
            '.lua1 .lua-box>*{pointer-events:none}',
            '.lua1 .lua-options .lua-box{flex:1 1 0;margin:0 .28em}',
            '.lua1 .lua-caption{font-size:.94em;color:#b6c8df;margin-bottom:.28em}',
            '.lua1 .lua-value{font-size:1.25em;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.lua1 .lua-episodes{margin:0 -.25em;flex-wrap:wrap}',
            '.lua1 .lua-ep{padding:1em .4em;text-align:center;width:calc(20% - .5em);margin:.25em;position:relative;overflow:hidden}',
            '.lua1 .lua-ep.lua-last{box-shadow:inset 0 0 0 .12em #6cb7ff}',
            '.lua1 .lua-progress{position:absolute;left:0;bottom:0;height:.25em;background:#6bb2ff}',
            '.lua1 .lua-box.focus{color:#101b33;background:#fff;box-shadow:0 0 0 .12em #68adff}',
            '.lua1 .focus .lua-caption{color:#40557b}',
            '.lua1 .lua-note{color:#c2cde1;margin:.65em 0 0;line-height:1.4}',
            '.lua1 .lua-wait{margin:1em 0;font-size:1.2em;color:#cbdaed}',
            '.lua1 .lua-full{text-align:center;background:#2966b5;padding:1em;margin-top:.7em}',
            '.lua1 .lua-roll{font-size:1.12em;color:#e6f1ff;margin-bottom:.35em}',
            '.lua1 .lua-play{margin-right:.45em;color:#ffda56}.lua1 .focus .lua-play{color:#2166c5}'
        ].join('')).appendTo('head');
    }
    function div(type, text) {
        var el = $('<div></div>').addClass(type);
        if (text !== undefined) el.text(text);
        return el;
    }
    function head(s, info) {
        var body = div('lua1'), header = div('lua-head');
        header.append(div('lua-logo').html(mark), div('', NAME), div('lua-meta', info || ''));
        return body.append(header, div('lua-name', s.title));
    }
    function btn(kind, label, action) {
        return div('selector lua-box ' + kind).data('luafn', action).append(div('lua-value', label));
    }
    function exit(s) {
        cancel(s);
        active = null;
        if (s.open) { s.open = false; L.Modal.close(); }
        if (s.context && typeof s.context.onBack === 'function') s.context.onBack();
        else L.Controller.toggle('content');
    }
    function view(s, body, focus) {
        s.body = body;
        var target = focus && focus[0];
        function select(el) {
            var fn = $(el).closest('.lua-box').data('luafn');
            if (typeof fn === 'function' && active === s) fn();
        }
        if (s.open && typeof L.Modal.update === 'function') {
            L.Modal.update(body);
            if (L.Modal.toggle) L.Modal.toggle(target);
            else if (target) L.Controller.collectionFocus(target, body);
        } else {
            if (s.open) L.Modal.close();
            s.open = true;
            L.Modal.open({title: '', html: body, size: 'medium', mask: true, select: target,
                onSelect: select, onBack: function () { exit(s); }});
        }
    }
    function busy(s, message) {
        var button = btn('lua-full', 'Отмена', function () { exit(s); });
        view(s, head(s).append(div('lua-wait', message), button), button);
    }
    function failure(s, title, message) {
        var again = btn('lua-full', 'Повторить', function () { fetchList(s); });
        view(s, head(s, 'v' + VERSION).append(div('lua-roll', title), div('lua-note', message), again), again);
    }
    function pick(s, title, options, selected, callback) {
        options.forEach(function (o) { o.selected = o.id === selected; });
        L.Select.show({title: title, items: options, onSelect: function (choice) {
            if (active === s) callback(choice.id);
        }, onBack: function () {
            if (active === s) L.Controller.toggle('modal');
        }});
    }
    function key(s, ep) {
        return s.key + (ep.season === null ? '' : ':' + ep.season + ':' + ep.no);
    }
    function progress(s, ep) {
        var hash = L.Utils.hash('lampaua:' + key(s, ep));
        var meta = L.Timeline.link ? L.Timeline.link(s.movie, ep.season, ep.no) : null;
        return L.Timeline.view(hash, meta);
    }
    function remember(s, ep) {
        var recent = read('recent', []);
        if (!Array.isArray(recent)) recent = [];
        recent = recent.filter(function (x) { return x && x.key !== s.key; });
        recent.unshift({key:s.key, season:ep.season, no:ep.no});
        save('recent', recent.slice(0, 60));
    }
    function prepare(s) {
        var recent = read('recent', []), previous;
        if (Array.isArray(recent)) previous = recent.filter(function (x) { return x && x.key === s.key; })[0];
        var want = s.current || s.context || {};
        if (want.season == null) want = previous || {};
        s.season = s.list[0];
        s.list.forEach(function (group) {
            if (group.no === want.season || (s.season.no === 0 && group.no === 1 && want.season == null)) s.season = group;
        });
        s.current = s.season.rows[0];
        s.season.rows.forEach(function (ep) {
            if (ep.no === (want.episode || want.no || (previous && previous.season === s.season.no && previous.no))) s.current = ep;
        });
        render(s);
    }
    function modes(ep) {
        var items = [];
        if (ep.hls) items.push(
            {id:'auto', title:'Авто', subtitle:'HLS · по скорости соединения'},
            {id:'360', title:'360p', subtitle:'HLS · экономия трафика'},
            {id:'720', title:'720p', subtitle:'HLS · HD, если есть в источнике'}
        );
        if (ep.dash) items.push({id:'1080', title:'До 1080p', subtitle:'DASH · Full HD, если доступно на устройстве'});
        return items;
    }
    function mode(s, ep) {
        var opts = modes(ep);
        return opts.filter(function (v) { return v.id === s.mode; })[0] || opts[0];
    }
    function voices(ep) {
        var seen = [], list = [{id:'', title:'Как в плеере'}];
        ep.tracks.forEach(function (v) {
            if (!v || seen.indexOf(v) >= 0) return;
            seen.push(v);
            list.push({id:v, title:v});
        });
        return list;
    }
    function audio(s, ep) {
        return ep.tracks.indexOf(s.voice) >= 0 ? s.voice : '';
    }
    function render(s) {
        var group = s.season, tv = group.no !== null, rows = group.rows;
        var body = head(s, tv ? 'Сезон ' + group.no + '  /  Серий ' + rows.length : 'Фильм');
        var tools = div('lua-options').appendTo(body), focus;
        function option(label, handler) {
            var el = btn('lua-setting', '', handler).prepend(div('lua-caption', label + ' ▾'));
            tools.append(el);
            return el.find('.lua-value');
        }
        if (tv) {
            option('Сезон', function () {
                pick(s, 'Сезон', s.list.map(function (g) {
                    return {id:g.no, title:'Сезон ' + g.no, subtitle:'Серий ' + g.rows.length};
                }), group.no, function (no) {
                    if (no !== group.no) {
                        s.season = s.list.filter(function (g) { return g.no === no; })[0];
                        s.current = s.season.rows[0];
                    }
                    render(s);
                });
            }).text('Сезон ' + group.no);
        }
        var voice = option('Озвучка', function () {
            pick(s, 'Озвучка', voices(s.current), audio(s, s.current), function (v) {
                s.voice = v; save('voice', v); render(s);
            });
        });
        var quality = option('Качество', function () {
            pick(s, 'Качество', modes(s.current), mode(s, s.current).id, function (v) {
                s.mode = v; save('mode', v); render(s);
            });
        });
        var now = div('lua-roll').appendTo(body);
        var grid = div(tv ? 'lua-episodes' : '').appendTo(body);
        function point(ep) {
            s.current = ep;
            voice.text(audio(s, ep) || 'Как в плеере');
            quality.text(mode(s, ep).title);
            var time = progress(s, ep);
            var info = [tv ? 'Серия ' + ep.no : 'Просмотр'];
            if (ep.duration > 0) info.push(Math.round(ep.duration / 60) + ' мин');
            if (time.percent >= 90) info.push('Просмотрено');
            else if (time.percent > 0) info.push('Просмотрено ' + Math.floor(time.percent) + '%');
            if (ep.subs.length) info.push('Субтитры');
            now.text(info.join('   ·   '));
        }
        rows.forEach(function (ep) {
            var time = progress(s, ep);
            var button = btn(tv ? 'lua-ep' : 'lua-full', tv ? String(ep.no) :
                (time.percent > 0 && time.percent < 90 ? 'Продолжить' : 'Смотреть'), function () {
                point(ep); play(s);
            });
            if (ep === s.current) { focus = button; button.addClass('lua-last'); }
            if (time.percent > 0) button.append(div('lua-progress').css('width', Math.min(100, time.percent) + '%'));
            button.on('hover:focus', function () { point(ep); });
            grid.append(button);
        });
        body.append(div('lua-note', tv ? 'OK — запустить серию. ↑ — выбор сезона, звука и качества.' :
            'OK — запустить фильм. ↑ — выбор звука и качества.'));
        point(s.current);
        view(s, body, focus);
    }

    function playerItem(s, ep) {
        var target = mode(s, ep).id, dash = target === '1080' && !!ep.dash;
        var label = s.title + (ep.season === null ? '' : ' · ' + ep.season + ' сезон · ' + ep.no + ' серия');
        var entry = {
            title: label, url: dash ? ep.dash : ep.hls, card: s.movie,
            translate: {tracks: ep.tracks.map(function (n, i) { return {language: n || ('Дорожка ' + (i + 1))}; })},
            subtitles: ep.subs, timeline: progress(s, ep), hls_manifest_timeout: 18000,
            lampaua: {serial:s.serial, no:ep.no, voice:audio(s, ep), level:parseInt(target, 10) || 0}
        };
        if (dash && ep.hls) entry.url_reserve = ep.hls;
        // Let Lampa use the device's default decoder in automatic mode.
        if (!dash && target !== 'auto' && (!L.Storage.field || L.Storage.field('player') !== 'tizen')) {
            entry.hls_type = 'hlsjs';
        }
        return entry;
    }
    var serial = 0, playing = null;
    function observePlayer() {
        if (L.Player.listener && L.Player.listener.follow) {
            L.Player.listener.follow('start', function (entry) {
                playing = null;
                if (!active || !entry || !entry.lampaua || entry.lampaua.serial !== active.serial) return;
                playing = entry.lampaua;
                playing.soundChosen = playing.levelChosen = false;
                var s = active;
                s.season.rows.forEach(function (ep) {
                    if (ep.no === playing.no) { s.current = ep; remember(s, ep); }
                });
            });
            L.Player.listener.follow('destroy', function () { playing = null; });
        }
        var listener = L.PlayerVideo && L.PlayerVideo.listener;
        if (!listener || !listener.follow) return;
        // Respond only once to our own media; later changes belong to the viewer.
        listener.follow('tracks', function (event) {
            var p = playing;
            if (!p || p.soundChosen || !p.voice || !active || active.serial !== p.serial) return;
            var i = active.current.tracks.indexOf(p.voice), tracks = event.tracks || [];
            if (i < 0 || !tracks[i]) return;
            p.soundChosen = true;
            try {
                for (var j = 0; j < tracks.length; j++) {
                    if (j !== i && tracks[j].enabled) tracks[j].enabled = false;
                    tracks[j].selected = i === j;
                }
                tracks[i].enabled = true;
            } catch (err) { L.Noty.show('LampaUA · Выбери дорожку в меню звука плеера'); }
        });
        listener.follow('levels', function (event) {
            var p = playing, best = null, height = 0;
            if (!p || p.levelChosen || !p.level || !active || active.serial !== p.serial) return;
            var list = event.levels || [];
            list.forEach(function (level) {
                var h = Number(level.height) || parseInt((level.title || '').split('x').pop(), 10);
                if (h && h <= p.level + 10 && h > height && !level.change_quality && ('enabled' in level)) {
                    best = level;
                    height = h;
                }
            });
            if (!best) return;
            p.levelChosen = true;
            try {
                best.enabled = true;
                list.forEach(function (level) { level.selected = level === best; });
            } catch (err) { L.Noty.show('LampaUA · Качество можно выбрать в плеере'); }
        });
    }
    function play(s) {
        if (!s.open || s !== active) return;
        if (Date.now() - s.received > 30 * 60 * 1000) return fetchList(s);
        s.serial = ++serial;
        var playlist = s.season.rows.map(function (ep) { return playerItem(s, ep); });
        var first = $.extend({}, playlist[s.season.rows.indexOf(s.current)]);
        if (playlist.length > 1) first.playlist = playlist;
        s.open = false;
        L.Modal.close();
        L.Controller.toggle('content');
        remember(s, s.current);
        if (s.movie.id && L.Favorite && L.Favorite.add) {
            try { L.Favorite.add('history', s.movie, 100); } catch (ignore) {}
        }
        function returned() {
            if (s !== active || s.open) return;
            playing = null;
            if (Date.now() - s.received > 30 * 60 * 1000) fetchList(s);
            else render(s);
        }
        try {
            if (L.Player.runas) L.Player.runas('lampa');
            L.Player.play(first);
            if (L.Player.playlist) L.Player.playlist(playlist);
            if (L.Player.callback) L.Player.callback(returned);
        } catch (err) {
            returned();
            L.Noty.show('LampaUA · Плеер не запустился. Попробуй другое качество.');
        }
    }

    function start(movie, context) {
        if (active && active.open) return;
        var tv = movie.name || movie.original_name || movie.first_air_date;
        var title = clean(movie.title || movie.name || movie.original_title || movie.original_name || NAME);
        var s = {
            movie:movie, context:context || {}, title:title, epoch:0, open:false,
            voice:read('voice', ''), mode:read('mode', 'auto'),
            key:(tv ? 'tv:' : 'movie:') + (movie.source || 'tmdb') + ':' +
                (movie.id || movie.imdb_id || movie.kinopoisk_id || L.Utils.hash(title))
        };
        active = s;
        fetchList(s);
    }
    function inject(e) {
        if (!e || (e.type !== 'complite' && e.type !== 'complete')) return;
        var movie = (e.data && e.data.movie) || (e.object && e.object.card);
        var act = e.object && e.object.activity;
        var root = act && act.render ? $(act.render()) : $(e.body);
        if (!movie || movie.blocked || !root.length) return;
        var box = root.find('.buttons--container').eq(0);
        var anchor = root.find('.view--torrent').eq(0);
        if (!box.length && anchor.length) box = anchor.parent();
        if (!box.length || box.find('.view--lampaua').length) return;
        var button = $('<div class="full-start__button selector view--lampaua"></div>');
        button.attr('data-subtitle', 'Фильмы и сериалы · ' + VERSION)
            .html(mark + '<span>LampaUA</span>')
            .on('hover:enter', function (event, context) { start(movie, context); });
        box.prepend(button);
    }
    function setName() {
        if (!ownScript || !L.Plugins || !L.Plugins.get || !L.Plugins.save) return;
        var changed = false;
        L.Plugins.get().forEach(function (p) {
            if (p && !p.name && typeof p.url === 'string' && p.url.split('?')[0] === ownScript) {
                p.name = NAME;
                changed = true;
            }
        });
        if (changed) L.Plugins.save();
    }
    function init() {
        if (w.LampaUA) return;
        if (!w.Lampa || !w.Lampa.Listener || !w.Lampa.Player || !(w.jQuery || w.$)) {
            if (++retries < 120) w.setTimeout(init, 250);
            return;
        }
        L = w.Lampa;
        $ = w.jQuery || w.$;
        w.LampaUA = {name:NAME, version:VERSION};
        style();
        L.Listener.follow('full', inject);
        observePlayer();
        try { setName(); } catch (ignore) {}
    }
    init();
})(window);
