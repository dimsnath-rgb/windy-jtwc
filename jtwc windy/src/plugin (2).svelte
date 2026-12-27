<!-- Windy réserve un petit emplacement au plugin ; le menu, lui, flotte sur la carte. -->
<section class="host">🌀 Cyclones JTWC</section>

<div class="float" use:floating on:touchmove|stopPropagation on:wheel|stopPropagation>
    <button class="fab" class:alert={ demo || stale || !!error } on:click={ () => (opened = !opened) }>
        🌀 <b>JTWC</b>{#if demo}&nbsp;· EXEMPLE{:else}&nbsp;· { summary }{/if}
        <span class="arrow">{ opened ? '▲' : '▼' }</span>
    </button>

    {#if opened}
    <div class="menu">
    {#if error}
        <p class="note">{ error }</p>
    {/if}
    {#if stale}
        <p class="note">Données anciennes du { both(generated) }. Vérifie l'action donnees-jtwc.</p>
    {/if}
    {#if demo}
        <p class="note">EXEMPLE du 7 octobre 2026, pas la situation actuelle.</p>
    {/if}
    {#if failed.length}
        <p class="small">Fichiers non lus : { failed.join(', ') }. Vérifie sur le site du JTWC.</p>
    {/if}

    <div class="mb-10">
        <button class="btn main" on:click={ () => load() }>Actualiser</button>
        <button class="btn" on:click={ satellite }>Image satellite</button>
        <button class="btn" on:click={ demo ? () => load() : showDemo }>
            { demo ? 'Quitter l’exemple' : 'Voir un exemple' }
        </button>
    </div>

    <label class="opt"><input type="checkbox" bind:checked={ showPast } on:change={ draw } /> Trajectoire passée</label>
    <label class="opt"><input type="checkbox" bind:checked={ showRadii } on:change={ draw } /> Rayons de vent actuels (34, 50, 64 kt)</label>
    <label class="opt"><input type="checkbox" bind:checked={ showFutureRadii } on:change={ draw } /> Rayons de vent prévus (34 kt)</label>
    <label class="opt"><input type="checkbox" bind:checked={ showInvests } on:change={ draw } /> Zones suspectes (invests)</label>

    {#if !loading && !error && !storms.length}
        <p class="small">Aucun cyclone ni alerte de formation en cours au JTWC.</p>
    {/if}

    {#each storms as s (s.id)}
        <div class="card" on:click={ () => pick(s.position.lat, s.position.lon) }>
            <b>{ s.label }</b>{#if s.final} · dernier bulletin{/if}<br />
            {#if s.kind === 'warning'}
                <span class="dot" style="background:{ colour(s.position.wind) }"></span>
                { s.position.wind } kt ({ kmh(s.position.wind) } km/h){#if s.pressure} · { s.pressure } hPa{/if}<br />
                {#if s.move}Déplacement : { s.move.dir }° à { kmh(s.move.kt) } km/h<br />{/if}
                Bulletin n°{ s.warningNo } · position de { both(s.position.t) }
            {:else}
                Risque de formation sous 24 h : { s.chance || 'non précisé' }
            {/if}
        </div>
    {/each}

    {#if showInvests}
        {#each invests as inv (inv.code)}
            <div class="card" on:click={ () => pick(inv.lat, inv.lon) }>
                <b>Invest { inv.code }</b><br />
                Risque de cyclone sous 24 h : { inv.chance || 'non précisé' }
            </div>
        {/each}
    {/if}

    <div class="small">
        {#each SCALE as step}
            <span class="leg"><span class="dot" style="background:{ step.c }"></span>{ step.t }</span>
        {/each}
    </div>
    <p class="small">
        Source : JTWC (US Navy / Air Force). Vents moyennés sur 1 minute, donc plus élevés que
        ceux de Météo-France ou du FMS (10 minutes). Ne remplace pas les alertes officielles.
        {#if generated && !demo}<br />Données reçues : { both(generated) }{/if}
    </p>
    <button class="btn" on:click={ quit }>✕ Quitter le plugin</button>
    </div>
    {/if}
</div>

<script lang="ts">
    import bcast from '@windy/broadcast';
    import store from '@windy/store';
    import { map } from '@windy/map';
    import { onDestroy, onMount } from 'svelte';

    import config from './pluginConfig';
    import { parseTcw, parseAbpw, unwrap, quadrantRing, corridor } from './jtwc';
    import type { Storm, Invest, Fix } from './jtwc';
    import { EXEMPLE } from './exemple';

    const { title } = config;

    // Données préparées par GitHub (action donnees-jtwc). __REPO__ est rempli à la publication.
    const SOURCE = 'https://raw.githubusercontent.com/__REPO__/data/jtwc.json';
    const REF_LON = 165; // Nouvelle-Calédonie, pour rester continu autour du 180°

    const SCALE = [
        { max: 33, c: '#5ec8ff', t: '< 63 km/h' },
        { max: 47, c: '#4ade80', t: '63-87' },
        { max: 63, c: '#facc15', t: '89-117' },
        { max: 89, c: '#fb923c', t: '119-165' },
        { max: 115, c: '#ef4444', t: '167-213' },
        { max: Infinity, c: '#d946ef', t: '≥ 215' },
    ];

    let storms: Storm[] = [];
    let invests: Invest[] = [];
    let failed: string[] = [];
    let error: string | null = null;
    let loading = false;
    let stale = false;
    let demo = false;
    let generated = 0;
    let showPast = true;
    let showRadii = true;
    let showFutureRadii = false;
    let showInvests = true;
    let layers: any[] = [];
    let timer: ReturnType<typeof setInterval>;
    let request = 0;

    // Sur téléphone le menu reste replié pour laisser la carte visible.
    const narrow = window.innerWidth < 768;
    let opened = !narrow;

    $: summary = loading
        ? 'chargement…'
        : [
              storms.length ? `${storms.length} système${storms.length > 1 ? 's' : ''}` : 'aucun cyclone',
              showInvests && invests.length ? `${invests.length} invest${invests.length > 1 ? 's' : ''}` : '',
          ].filter(Boolean).join(' · ');

    // Déplace le menu au niveau de la page pour que les barres de Windy ne le cachent pas.
    const floating = (node: HTMLElement) => {
        document.body.appendChild(node);
        return { destroy: () => node.remove() };
    };

    const quit = () => bcast.emit('rqstClose', config.name as any);

    const pick = (lat: number, lon: number) => {
        focus(lat, lon);
        opened = !narrow;
    };

    const colour = (kt: number) => SCALE.find(s => kt <= s.max)!.c;
    const kmh = (kt: number) => Math.round(kt * 1.852);
    const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

    const fmt = (t: number, timeZone: string) =>
        new Intl.DateTimeFormat('fr-FR', {
            timeZone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
        }).format(new Date(t));
    const both = (t: number) => `${fmt(t, 'Pacific/Noumea')} NC (${fmt(t, 'UTC')} UTC)`;

    const satellite = () => store.set('overlay', 'satellite');

    const clear = () => {
        layers.forEach(l => l.remove());
        layers = [];
    };

    const add = (layer: any) => {
        layer.addTo(map);
        layers.push(layer);
        return layer;
    };

    const focus = (lat: number, lon: number) => map.setView([lat, unwrap(lon, REF_LON)], 5);

    const popup = (lat: number, lon: number, html: string) =>
        new L.Popup().setLatLng([lat, lon]).setContent(html).openOn(map);

    // Point coloré (avec étiquette facultative) dessiné en HTML.
    const dot = (lat: number, lon: number, fill: string, radius: number, html: string, label = '') => {
        const size = radius * 2 + 3;
        const text = label
            ? `<span style="position:absolute;left:${size + 4}px;top:50%;transform:translateY(-50%);background:#fff;color:#000;font:bold 12px sans-serif;padding:1px 5px;border-radius:4px;white-space:nowrap">${label}</span>`
            : '';
        const icon = new L.DivIcon({
            className: 'jtwc-icon',
            html: `<div style="position:relative;width:${size}px;height:${size}px;box-sizing:border-box;border-radius:50%;border:1.5px solid #000;background:${fill};cursor:pointer">${text}</div>`,
            iconSize: [size, size],
            iconAnchor: [size / 2, size / 2],
        });
        add(new L.Marker([lat, lon], { icon })).on('click', () => popup(lat, lon, html));
    };

    const line = (points: [number, number][], dashed: boolean) => {
        add(new L.Polyline(points, { color: '#000', weight: 5, opacity: 0.5 }));
        add(new L.Polyline(points, { color: '#fff', weight: 2.5, dashArray: dashed ? '6 7' : undefined }));
    };

    // Zone colorée ; si Windy la refuse, on trace au moins son contour.
    const ring = (points: [number, number][], c: string, fill = 0.12) => {
        try {
            add(new L.Polygon(points, { color: c, weight: 1.5, fillColor: c, fillOpacity: fill, interactive: false }));
        } catch (e) {
            add(new L.Polyline([...points, points[0]], { color: c, weight: 1.5 }));
        }
    };

    const drawStorm = (s: Storm) => {
        let ref = REF_LON;
        const place = (f: Fix) => {
            ref = unwrap(f.lon, ref);
            return [f.lat, ref] as [number, number];
        };
        const past = s.history.filter(f => f.t <= s.position.t).map(f => ({ f, p: place(f) }));
        ref = past.length ? past[past.length - 1].p[1] : REF_LON;
        const next = s.forecast.map(f => ({ f, p: place(f) }));
        const head = place(s.position);
        const name = esc(s.label);

        if (s.area) {
            ring(corridor(s.area, REF_LON), '#facc15', 0.18);
        }
        next.forEach(({ f, p }, i) => {
            const wanted = i === 0 ? showRadii : showFutureRadii;
            Object.keys(f.radii).forEach(kt => {
                if (wanted && (i === 0 || kt === '34') && f.radii[kt].some(v => v > 0)) {
                    ring(quadrantRing(p[0], p[1], f.radii[kt]), colour(+kt), i === 0 ? 0.15 : 0.05);
                }
            });
        });
        if (showPast && past.length) {
            line(past.map(x => x.p), true);
            past.forEach(({ f, p }) =>
                dot(p[0], p[1], colour(f.wind), 3, `<b>${name}</b><br>${both(f.t)}<br>${f.wind} kt (${kmh(f.wind)} km/h)`),
            );
        }
        if (next.length > 1) {
            line(next.map(x => x.p), false);
        }
        next.slice(1).forEach(({ f, p }) =>
            dot(p[0], p[1], colour(f.wind), 6, `<b>${name}</b><br>Prévision +${f.h} h<br>${both(f.t)}<br>${f.wind} kt (${kmh(f.wind)} km/h)`),
        );
        dot(head[0], head[1], colour(s.position.wind), 10, `<b>${name}</b><br>${both(s.position.t)}`, esc(s.code));
    };

    // Un problème de dessin ne doit ni cacher les données ni bloquer les autres tracés.
    const attempt = (what: string, action: () => void) => {
        try {
            action();
        } catch (e) {
            error = `Affichage impossible pour ${what} (${e instanceof Error ? e.message : e}).`;
        }
    };

    const draw = () => {
        clear();
        error = null;
        storms.forEach(s => attempt(s.code, () => drawStorm(s)));
        if (showInvests) {
            invests.forEach(inv =>
                attempt(inv.code, () => {
                    const lon = unwrap(inv.lon, REF_LON);
                    dot(inv.lat, lon, '#fde047', 8, `<b>Invest ${esc(inv.code)}</b><br>Risque sous 24 h : ${inv.chance || 'non précisé'}`, esc(inv.code));
                }),
            );
        }
    };

    const load = async (silent = false) => {
        const mine = ++request;
        demo = false;
        loading = !silent;
        try {
            const res = await fetch(SOURCE, { cache: 'no-store' });
            if (!res.ok) {
                throw new Error(`erreur ${res.status}`);
            }
            const data = await res.json();
            if (mine !== request) {
                return;
            }
            const bad: string[] = [...(data.errors || [])];
            const list: Storm[] = [];
            for (const file of data.storms) {
                try {
                    list.push(parseTcw(file.tcw, file.id));
                } catch (e) {
                    bad.push(file.id);
                }
            }
            const known = new Set(list.map(s => s.code));
            storms = list;
            invests = (data.advisories as string[]).flatMap(parseAbpw).filter(i => !known.has(i.code));
            failed = bad;
            generated = data.generated * 1000;
            stale = Date.now() - generated > 3 * 3600000;
            draw();
        } catch (e) {
            if (mine === request) {
                // On retire les anciens tracés : mieux vaut rien qu'une position périmée.
                storms = [];
                invests = [];
                clear();
                error = `Impossible de lire les données (${e instanceof Error ? e.message : e}). Vérifie que l'action donnees-jtwc a réussi sur GitHub.`;
            }
        } finally {
            if (mine === request) {
                loading = false;
            }
        }
    };

    const showDemo = () => {
        request++;
        demo = true;
        loading = false;
        error = null;
        stale = false;
        failed = [];
        invests = [];
        storms = [parseTcw(EXEMPLE, 'wp2726')];
        draw();
        pick(storms[0].position.lat, storms[0].position.lon);
    };

    export const onopen = (_params: unknown) => satellite();

    onMount(() => {
        satellite();
        load();
        timer = setInterval(() => demo || load(true), 10 * 60 * 1000);
    });

    onDestroy(() => {
        request++;
        clearInterval(timer);
        clear();
    });
</script>

<style lang="less">
    .host {
        padding: 4px 8px;
        font-size: 12px;
    }
    .float {
        position: fixed;
        left: 10px;
        top: 110px;
        z-index: 10000;
        width: 320px;
        max-width: calc(100vw - 90px);
        font-family: sans-serif;
        color: #fff;
        line-height: 1.35;
        pointer-events: none;
    }
    .fab {
        pointer-events: auto;
        padding: 9px 14px;
        border: 1px solid rgba(255, 255, 255, 0.35);
        border-radius: 22px;
        background: rgba(30, 34, 40, 0.92);
        color: #fff;
        font-size: 13px;
        cursor: pointer;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
    }
    .fab.alert {
        background: #a93226;
    }
    .arrow {
        margin-left: 6px;
        font-size: 10px;
    }
    .menu {
        pointer-events: auto;
        margin-top: 6px;
        padding: 10px;
        border-radius: 12px;
        background: rgba(30, 34, 40, 0.94);
        max-height: calc(100vh - 290px);
        overflow-y: auto;
        box-shadow: 0 2px 12px rgba(0, 0, 0, 0.45);
        p {
            margin: 0 0 8px;
        }
    }
    .btn {
        margin: 0 4px 6px 0;
        padding: 5px 10px;
        border: 1px solid rgba(255, 255, 255, 0.3);
        border-radius: 14px;
        background: transparent;
        color: #fff;
        font-size: 12px;
        cursor: pointer;
    }
    .btn.main {
        background: #9d0300;
        border-color: #9d0300;
    }
    .note {
        font-size: 11px;
        padding: 3px 8px;
        border-radius: 6px;
        background: rgba(200, 50, 50, 0.85);
    }
    .opt {
        display: block;
        color: #fff;
        font-size: 13px;
        margin-bottom: 4px;
    }
    .card {
        color: #fff;
        border: 1px solid rgba(128, 128, 128, 0.5);
        border-radius: 8px;
        padding: 8px 10px;
        margin-bottom: 8px;
        font-size: 13px;
        cursor: pointer;
    }
    .dot {
        display: inline-block;
        width: 9px;
        height: 9px;
        border-radius: 50%;
        margin-right: 4px;
    }
    .small {
        font-size: 11px;
        margin-top: 8px;
    }
    .leg {
        display: inline-block;
        margin-right: 8px;
    }
</style>
