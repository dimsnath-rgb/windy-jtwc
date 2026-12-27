// Lecture des fichiers publics du JTWC : .tcw (JMV 3.0) et avis ABPW10 / ABIO10.

export interface Fix {
    t: number; // heure UTC en millisecondes
    lat: number;
    lon: number;
    wind: number; // kt, moyenne sur 1 minute
}

export interface Forecast extends Fix {
    h: number;
    radii: Record<string, number[]>; // NE, SE, SO, NO en milles nautiques
}

export interface Area {
    from: [number, number]; // [lat, lon]
    to: [number, number];
    radius: number; // milles nautiques
}

export interface Storm {
    id: string;
    code: string;
    kind: 'warning' | 'alert';
    label: string;
    warningNo: number | null;
    final: boolean;
    forecast: Forecast[];
    history: Fix[];
    pressure: number | null;
    move: { dir: number; kt: number } | null;
    area: Area | null;
    chance: string | null;
    position: Fix;
}

export interface Invest {
    code: string;
    lat: number;
    lon: number;
    chance: string | null;
}

const TYPES: [string, string][] = [
    ['SUPER TYPHOON', 'Super typhon'],
    ['TYPHOON', 'Typhon'],
    ['HURRICANE', 'Ouragan'],
    ['SUBTROPICAL STORM', 'Tempête subtropicale'],
    ['TROPICAL STORM', 'Tempête tropicale'],
    ['TROPICAL DEPRESSION', 'Dépression tropicale'],
    ['TROPICAL CYCLONE', 'Cyclone tropical (JTWC)'],
];

const CHANCES: Record<string, string> = { LOW: 'faible', MEDIUM: 'moyen', HIGH: 'élevé' };

const coord = (value: string, hemi: string) =>
    (hemi === 'S' || hemi === 'W' ? -1 : 1) * parseFloat(value);

// Les fichiers .tcw donnent les positions en dixièmes de degré : "157N" = 15.7 N.
const tenth = (text: string) => coord(text.slice(0, -1), text.slice(-1)) / 10;

const stamp = (s: string) =>
    Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10));

const parseRadii = (text: string) => {
    const radii: Record<string, number[]> = {};
    const re = /R(\d{3})((?:\s+\d{3}\s+[NS][EW]\s+QD)+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
        radii[String(+m[1])] = (m[2].match(/\d{3}/g) || []).map(Number);
    }
    return radii;
};

const parseHistory = (lines: string[], century: string) => {
    const seen = new Map<number, Fix>();
    for (const line of lines) {
        const m = /^\d{2}(\d{8})\s+(\d+[NS])\s*(\d+[EW])\s+(\d+)\s*$/.exec(line);
        if (m) {
            const t = stamp(century + m[1]);
            seen.set(t, { t, lat: tenth(m[2]), lon: tenth(m[3]), wind: +m[4] });
        }
    }
    return [...seen.values()].sort((a, b) => a.t - b.t);
};

export const parseTcw = (text: string, id: string): Storm => {
    const lines = text.split(/\r?\n/).map(l => l.trimEnd());
    const flat = lines.join(' ').replace(/\s+/g, ' ');
    const start = lines.slice(0, 3).findIndex(l => /^(WARNING|ALERT)/.test(l));
    if (start < 0) {
        throw new Error('Format JTWC non reconnu');
    }
    const kind = lines[start].startsWith('WARNING') ? 'warning' : 'alert';
    const head = (lines[start + 1] || '').trim().split(/\s+/);
    const base = stamp(head[0]);
    const century = head[0].slice(0, 2);
    const history = parseHistory(lines, century);
    const suffix: Record<string, string> = { wp: 'W', ep: 'E', cp: 'C', sh: 'S', io: 'B' };
    const fallbackCode = id.slice(2, 4) + (suffix[id.slice(0, 2)] || '');

    const storm = {
        id,
        kind,
        final: /THIS IS THE FINAL WARNING/.test(flat),
        history,
        forecast: [] as Forecast[],
        pressure: null as number | null,
        move: null as Storm['move'],
        area: null as Area | null,
        chance: null as string | null,
        warningNo: null as number | null,
        code: fallbackCode,
        label: '',
    };

    if (kind === 'warning') {
        const code = head[1];
        const name = head[2];
        const subject = lines.find(l => l.startsWith('SUBJ:')) || '';
        const type = TYPES.find(([en]) => subject.includes(en));
        storm.code = code;
        storm.label = `${type ? type[1] : 'Système tropical'} ${code} (${name})`;
        storm.warningNo = +head[3] || null;
        for (const line of lines) {
            const m = /^T(\d{3})\s+(\d+[NS])\s+(\d+[EW])\s+(\d+)(.*)$/.exec(line);
            if (m) {
                storm.forecast.push({
                    h: +m[1],
                    t: base + +m[1] * 3600000,
                    lat: tenth(m[2]),
                    lon: tenth(m[3]),
                    wind: +m[4],
                    radii: parseRadii(m[5]),
                });
            }
        }
        const moved = /MOVEMENT PAST SIX HOURS - (\d+) DEGREES AT (\d+) KTS/.exec(flat);
        if (moved) {
            storm.move = { dir: +moved[1], kt: +moved[2] };
        }
        const mb = /MINIMUM CENTRAL PRESSURE AT \d{6}Z IS (\d+) MB/.exec(flat);
        if (mb) {
            storm.pressure = +mb[1];
        }
    } else {
        storm.label = `Alerte de formation (TCFA) ${fallbackCode}`;
        const box =
            /WITHIN (\d+) NM EITHER SIDE OF A LINE FROM ([\d.]+)([NS]) ([\d.]+)([EW]) TO ([\d.]+)([NS]) ([\d.]+)([EW])/.exec(
                flat,
            );
        if (box) {
            storm.area = {
                radius: +box[1],
                from: [coord(box[2], box[3]), coord(box[4], box[5])],
                to: [coord(box[6], box[7]), coord(box[8], box[9])],
            };
        }
        const chance = /WITHIN THE NEXT 24 HOURS IS (?:UPGRADED TO |DOWNGRADED TO )?(LOW|MEDIUM|HIGH)/.exec(flat);
        storm.chance = chance ? CHANCES[chance[1]] : null;
    }

    let position: Fix | undefined = storm.forecast[0] || history[history.length - 1];
    if (!position && storm.area) {
        position = { t: base, lat: storm.area.from[0], lon: storm.area.from[1], wind: 0 };
    }
    if (!position) {
        throw new Error('Aucune position dans le fichier');
    }
    return { ...storm, position } as Storm;
};

export const parseAbpw = (text: string): Invest[] => {
    const flat = text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ');
    const found = new Map<string, Invest>();
    const re = /\(INVEST (\d{2}[A-Z])\)/g;
    const marks: { code: string; at: number }[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(flat))) {
        marks.push({ code: m[1], at: m.index });
    }
    marks.forEach((mark, i) => {
        const end = i + 1 < marks.length ? marks[i + 1].at : flat.length;
        // Le paragraphe s'arrête à la rubrique suivante.
        const part = flat.slice(mark.at, end).split(/ (?:C\. SUBTROPICAL|\d\. [A-Z ]+ AREA \()/)[0];
        const moved = /IS NOW LOCATED NEAR ([\d.]+)([NS]) ([\d.]+)([EW])/.exec(part);
        const pos = moved || /NEAR ([\d.]+)([NS]) ([\d.]+)([EW])/.exec(part);
        if (!pos) {
            return;
        }
        const chance = /WITHIN THE NEXT 24 HOURS (?:IS|REMAINS) (?:UPGRADED TO |DOWNGRADED TO )?(LOW|MEDIUM|HIGH)/.exec(
            part,
        );
        found.set(mark.code, {
            code: mark.code,
            lat: coord(pos[1], pos[2]),
            lon: coord(pos[3], pos[4]),
            chance: chance ? CHANCES[chance[1]] : null,
        });
    });
    return [...found.values()];
};

// Garde les longitudes continues autour de la ligne de changement de date.
export const unwrap = (lon: number, ref: number) => lon + Math.round((ref - lon) / 360) * 360;

export const quadrantRing = (lat: number, lon: number, radii: number[]): [number, number][] => {
    const k = Math.cos((lat * Math.PI) / 180);
    const ring: [number, number][] = [];
    radii.forEach((nm, q) => {
        for (let a = 0; a <= 90; a += 10) {
            const b = ((q * 90 + a) * Math.PI) / 180;
            const r = nm / 60;
            ring.push([lat + r * Math.cos(b), lon + (r * Math.sin(b)) / k]);
        }
    });
    return ring;
};

// Couloir de la zone TCFA : "à moins de N milles de part et d'autre d'une ligne".
export const corridor = (area: Area, ref: number): [number, number][] => {
    const [lat1, l1] = area.from;
    const [lat2, l2] = area.to;
    const lon1 = unwrap(l1, ref);
    const lon2 = unwrap(l2, lon1);
    const k = Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
    const angle = Math.atan2(lat2 - lat1, (lon2 - lon1) * k);
    const r = area.radius / 60;
    const ring: [number, number][] = [];
    const cap = (lat: number, lon: number, start: number) => {
        for (let i = 0; i <= 12; i++) {
            const a = start + (i * Math.PI) / 12;
            ring.push([lat + r * Math.sin(a), lon + (r * Math.cos(a)) / k]);
        }
    };
    cap(lat2, lon2, angle - Math.PI / 2);
    cap(lat1, lon1, angle + Math.PI / 2);
    return ring;
};
