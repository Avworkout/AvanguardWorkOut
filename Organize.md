# PROMPT MASTER — AVANGUARD WORKOUT v3.1 (Client Modulare + Admin PT Dashboard Glassmorphism & Mappa Muscolare + DB Relazionale)

Agisci come un Senior Full-Stack Architect specializzato in PWA offline-first, Vanilla JS modulare, PostgreSQL/Supabase e Vercel Serverless Functions (zero-build, zero dipendenze npm non necessarie).

Dobbiamo evolvere il progetto esistente **Avanguard WorkOut** (`ver2.0/`) in un'architettura multi-tenant completa composta da **1 unico repository GitHub** con **2 progetti Vercel indipendenti** (`client/` e `admin/`), collegati allo stesso database **Supabase PostgreSQL** rifatto in forma relazionale, mantenendo **100% di retrocompatibilità** con i dati esistenti in `gym_sync`.

**REGOLA FONDAMENTALE SULL'ORDINE DI ESECUZIONE:**
Procedi per fasi ordinate, senza saltare dettagli e senza troncare file. **La migrazione dei dati da `gym_sync` (`supabase/migrate_from_gym_sync.js`) DEVE essere progettata ed eseguita esclusivamente come ULTIMA FASE**, solo dopo che schema DB, App Client e Dashboard Admin PT sono completi, testati e funzionanti. Non modificare né cancellare mai la tabella `gym_sync`.

---

## 1. ARCHITETTURA DEL REPOSITORY (2 PROGETTI VERCEL)

Riorganizza il progetto in questa struttura pulita:

```text
/
├── supabase/
│   ├── schema.sql                # Nuovo schema relazionale + indici + RLS sigillato (incl. custom_exercises)
│   └── migrate_from_gym_sync.js  # [ULTIMA FASE] Script Node idempotente una-tantum per migrare gym_sync
├── client/                       # Progetto Vercel #1 (Root Directory: client) -> App Atleta (PWA)
│   ├── api/
│   │   ├── sync.js               # Aggiornato per leggere/scrivere sul nuovo DB (stesso contratto JSON!)
│   │   └── parse-pdf.js          # Import AI Gemini (PDF + foto)
│   ├── css/
│   │   ├── tokens.css            # Variabili temi (dark/light + 18 accent)
│   │   ├── base.css              # Reset, layout, header, bottom nav Symbiote, modali, bottoni (incluso glass-danger)
│   │   ├── workout.css           # Card esercizi, per-block toggle, shine, note, timer recupero
│   │   ├── views.css             # Peso corporeo SVG, Report & Calcolatore 1RM/Avvicinamento, Impostazioni
│   │   └── backgrounds.css       # I 18 sfondi ambientali + animazione Splash Screen
│   ├── js/
│   │   ├── config.js             # Costanti, THEMES, BACKGROUNDS, UI_SVG, DAY_ICONS
│   │   ├── state.js              # Stato app, persistenza localStorage, dirty flag, durata settimane (6-9)
│   │   ├── sync.js               # Sync offline-safe con debounce, coda serializzata, "Apri nuovo", backup JSON
│   │   ├── parser.js             # Parsing blocchi, recuperi, progressioni S0-S9, full plan text parser
│   │   ├── timer.js              # Timer recupero wall-clock anti-standby
│   │   ├── workout.js            # Render scheda, tab giorni, card esercizi, per-block toggle, note, modali CRUD
│   │   ├── weight.js             # Vista peso corporeo, KPI, grafico SVG con stella obiettivo
│   │   ├── report.js             # Report Markdown + Calcolatore 1RM / Avvicinamento
│   │   ├── import-ai.js          # Modale import testo + PDF/foto con compressione client e Gemini API
│   │   ├── pdfexp.js             # Export PDF vettoriale jsPDF
│   │   ├── ui.js                 # Splash, Symbiote nav, temi/sfondi, modali, event delegation globale
│   │   └── main.js               # Entry point (ES Module)
│   ├── index.html
│   ├── manifest.json
│   ├── sw.js                     # Cache aggiornata con tutti i nuovi moduli CSS/JS
│   └── assets/                   # logo.png, logo-192.png, splash-skinny.png
└── admin/                        # Progetto Vercel #2 (Root Directory: admin) -> Dashboard Personal Trainer
    ├── api/
    │   ├── _lib/
    │   │   ├── db.js             # Helper fetch Supabase (SERVICE_ROLE_KEY) + rate-limit
    │   │   └── crypto.js         # Hashing deterministico HMAC-SHA256 (CODE_HASH_PEPPER) + validazione auth PT
    │   ├── auth.js               # Login PT tramite admin_code + creazione/registrazione nuovo PT (opzionale protetta)
    │   ├── dashboard.js          # KPI mensili, breakdown tipologia clienti, incassi mensili, ricerca globale, scadenze
    │   ├── clients.js            # CRUD profili clienti, generazione/rigenerazione client_code, note private PT
    │   ├── plans.js              # CRUD schede cliente, toggle attiva/archivio, campi segreti (privato/studio, prezzo, saldata, ricontatto)
    │   ├── shifts.js             # CRUD template turni + voci calendario Supershift + rotazioni + riepilogo mese
    │   ├── exercises.js          # CRUD esercizi custom PT (GET con JOIN nome PT, POST, PUT/DELETE solo autore)
    │   └── parse-pdf.js          # Riutilizzo import AI PDF/foto per velocizzare la creazione schede lato PT
    ├── data/
    │   └── exercises-base.json   # Catalogo base offline-first in italiano mappato sugli ID muscolari SVG
    ├── css/
    │   ├── tokens.css            # Palette dark glassmorphism (charcoal/slate, pannelli traslucidi, accent giallo opaco + rosso cremisi solo per muscolo attivo)
    │   ├── layout.css            # Desktop dock verticale slim flottante + canvas aperto + adattamento Mobile nativo (bottom nav + card)
    │   ├── components.css        # Card glass KPI, donut/bar chart, badge Privato/Studio, modali, split-screen editor
    │   ├── body-map.css          # Canvas anatomico SVG, hover/selezione singolo muscolo con glow rosso, pillola flottante, pagina libreria esercizi
    │   └── calendar.css          # Griglia mensile Supershift, pillole multi-turno impilate, pannello pennello & riepilogo
    ├── js/
    │   ├── api.js                # Client fetch verso /api/* con header x-admin-code in sessione
    │   ├── state.js              # Stato dashboard PT (trainer, clients, plans, shifts, exercises, filtri, view attiva)
    │   ├── auth.js               # Schermata login PT con codice + logout / cambio PT
    │   ├── body-map.js           # Mappa anatomica SVG (Fronte/Retro), hover/click singolo muscolo rosso, badge flottante
    │   ├── exercises.js          # Pagina esercizi per muscolo (base + custom), filtri, modale "+ Aggiungi esercizio", badge "Aggiunto da [Nome PT]"
    │   ├── dashboard.js          # Dashboard floating glassmorphism: corpo centrale, Panoramica Mese 2x2, scadenze, Da Ricontattare, grafici
    │   ├── archive.js            # Archivio clienti (master-detail su desktop, lista->dettaglio su mobile) + profilo cliente
    │   ├── plan-editor.js        # Editor "Nuova scheda" 50/50 split-screen (desktop) / tab Anteprima-Editor (mobile) + pescaggio dalla libreria esercizi + import AI
    │   ├── plan-pdf.js           # Generatore PDF scheda pulita (jsPDF) per clienti che non usano l'app
    │   ├── calendar.js           # Calendario stile Supershift (multi-turno/giorno, modalità pennello, rotazioni, riepilogo mese, export PDF)
    │   └── main.js               # Router viste (Dashboard, Esercizi, Archivio, Nuova Scheda, Calendario), responsive switch, modale "Crea nuovo utente"
    ├── index.html
    ├── manifest.json             # PWA separata installabile dal PT
    └── sw.js

    ---

    2. DATABASE RELAZIONALE (SUPABASE POSTGRESQL) & SICUREZZA
Variabili d'ambiente condivise (Vercel, entrambi i progetti)
SUPABASE_URL

SUPABASE_SERVICE_ROLE_KEY

CODE_HASH_PEPPER (stringa casuale lunga almeno 32 caratteri usata per HMAC-SHA256 lato server)

GEMINI_API_KEY

Regole di sicurezza e Hashing
RLS attivo su TUTTE le tabelle con 0 policy pubbliche: il database è completamente sigillato dall'esterno; solo le Serverless Functions Vercel vi accedono tramite SUPABASE_SERVICE_ROLE_KEY.

Nessun codice salvato in chiaro nel DB:

Sia trainers.admin_code_hash che clients.client_code_hash memorizzano esclusivamente l'hash HMAC-SHA256 (crypto.createHmac('sha256', CODE_HASH_PEPPER).update(normalizedCode).digest('hex')).

Normalizzazione coerente: .trim() (identica in client, admin e script finale di migrazione).

Codici PT (trainers) e codici cliente (clients) stanno in tabelle separate e NON sono collegati tra loro: un PT può usare lo stesso codice del proprio account atleta senza conflitti, e più PT operano in isolamento multi-tenant (WHERE trainer_id = $1).

Alla creazione cliente o rigenerazione codice, il server salva solo client_code_hash e client_code_hint (es. avg-••••-7k2) e mostra il codice in chiaro una sola volta nella modale di conferma con pulsante "Copia codice".

Isolamento dati segreti PT: l'API client (/api/sync) NON deve mai leggere né restituire channel, price, is_paid, recontact_date, private_notes, custom_exercises o dati dei trainers.

Schema Tabelle (supabase/schema.sql)
trainers

id UUID PK default gen_random_uuid()

admin_code_hash TEXT UNIQUE NOT NULL

name TEXT NOT NULL

created_at TIMESTAMPTZ DEFAULT now()

clients

id UUID PK default gen_random_uuid()

trainer_id UUID REFERENCES trainers(id) ON DELETE SET NULL (nullable per utenti autonomi)

client_code_hash TEXT UNIQUE NOT NULL

client_code_hint TEXT DEFAULT ''

name TEXT NOT NULL

phone TEXT DEFAULT ''

private_notes TEXT DEFAULT '' (visibile solo al PT)

created_at TIMESTAMPTZ DEFAULT now()

updated_at TIMESTAMPTZ DEFAULT now()

workout_plans

id UUID PK default gen_random_uuid()

client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE

trainer_id UUID REFERENCES trainers(id) ON DELETE SET NULL

title TEXT NOT NULL DEFAULT 'Scheda 1'

total_weeks SMALLINT NOT NULL DEFAULT 6 CHECK (total_weeks BETWEEN 6 AND 9)

days_json JSONB NOT NULL DEFAULT '[]'::jsonb (stessa struttura days[] dell'app client: id, name, icon, isOpen, exercises[])

is_active BOOLEAN NOT NULL DEFAULT true (indice parziale univoco: max 1 scheda attiva per client_id)

Campi segreti lato PT:

channel TEXT NOT NULL DEFAULT 'privato' CHECK (channel IN ('privato', 'studio', 'online'))

price NUMERIC(8,2) NULL (vincolo CHECK: se channel = 'studio' allora price IS NULL)

is_paid BOOLEAN NOT NULL DEFAULT false

start_date DATE NOT NULL DEFAULT CURRENT_DATE

recontact_date DATE NOT NULL (calcolata di default come start_date + (total_weeks * 7) - 7, modificabile manualmente)

created_at TIMESTAMPTZ DEFAULT now()

updated_at TIMESTAMPTZ DEFAULT now()

client_progress

client_id UUID PK REFERENCES clients(id) ON DELETE CASCADE

current_user_id TEXT

extra_users_json JSONB NOT NULL DEFAULT '[]'::jsonb

current_week SMALLINT NOT NULL DEFAULT 1 CHECK (current_week BETWEEN 0 AND 12)

logs JSONB NOT NULL DEFAULT '{}'::jsonb

carried JSONB NOT NULL DEFAULT '{}'::jsonb

body_weight JSONB NOT NULL DEFAULT '{}'::jsonb

body_weight_goal JSONB NOT NULL DEFAULT '{}'::jsonb

ui_prefs JSONB NOT NULL DEFAULT '{"theme":"red","mode":"dark","bgStyle":1}'::jsonb

updated_at BIGINT NOT NULL DEFAULT 0

shift_templates (Calendario Supershift)

id UUID PK default gen_random_uuid()

trainer_id UUID NOT NULL REFERENCES trainers(id) ON DELETE CASCADE

label TEXT NOT NULL (es. Studio, PT, Online, Riposo)

color TEXT NOT NULL

start_time TIME NULL

end_time TIME NULL

break_minutes SMALLINT NOT NULL DEFAULT 0

pay_type TEXT NOT NULL DEFAULT 'none' CHECK (pay_type IN ('hourly', 'fixed', 'none'))

pay_rate NUMERIC(8,2) NOT NULL DEFAULT 0

sort_order SMALLINT NOT NULL DEFAULT 0

shift_entries (Turni piazzati sul calendario)

id UUID PK default gen_random_uuid()

trainer_id UUID NOT NULL REFERENCES trainers(id) ON DELETE CASCADE

template_id UUID NOT NULL REFERENCES shift_templates(id) ON DELETE CASCADE

shift_date DATE NOT NULL

custom_start TIME NULL

custom_end TIME NULL

note TEXT DEFAULT ''

client_id UUID NULL REFERENCES clients(id) ON DELETE SET NULL

created_at TIMESTAMPTZ DEFAULT now()

custom_exercises (Esercizi aggiunti dai PT)

id UUID PK default gen_random_uuid()

trainer_id UUID NOT NULL REFERENCES trainers(id) ON DELETE CASCADE

muscle_group TEXT NOT NULL CHECK (muscle_group IN ('chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'abs', 'quads', 'hamstrings', 'glutes', 'calves', 'traps'))

secondary_muscles TEXT[] NOT NULL DEFAULT '{}'

name TEXT NOT NULL

equipment TEXT NOT NULL DEFAULT '' (es. Bilanciere, Manubri, Cavi, Macchina, Corpo libero)

difficulty TEXT NOT NULL DEFAULT 'intermedio' CHECK (difficulty IN ('base', 'intermedio', 'avanzato'))

description TEXT NOT NULL DEFAULT '' (esecuzione passo-passo)

cues TEXT NOT NULL DEFAULT '' (note tecniche / errori comuni)

video_url TEXT NOT NULL DEFAULT '' (link YouTube opzionale)

is_shared BOOLEAN NOT NULL DEFAULT true (se true, visibile a tutti i PT della piattaforma con attribuzione; se false, visibile solo al PT creatore)

created_at TIMESTAMPTZ DEFAULT now()

updated_at TIMESTAMPTZ DEFAULT now()

Indice su (muscle_group, is_shared) e (trainer_id).

3. REFACTORING APP CLIENT (client/)
Smista l'attuale codice monolitico (app.js, styles.css, index.html) nei file modulari elencati nella struttura sopra, usando ES Modules nativi (<script type="module" src="js/main.js">) senza introdurre bundler, mantenendo intatte tutte le funzionalità esistenti:

Splash screen animata, bottom nav liquida Symbiote, 18 temi + 18 sfondi ambientali + modalità Scuro/Chiaro.

Scheda a giorni con card esercizi, per-block toggle, effetto shine, note per settimana, progressioni S0–S9 (durata 6–9 settimane) e timer recupero wall-clock anti-standby.

Vista Peso Corporeo con KPI, storico modificabile e grafico SVG con stella obiettivo.

Vista Report con export Markdown, export PDF vettoriale (jsPDF) e Calcolatore 1RM (formula Epley) + serie di avvicinamento.

Import scheda da Testo e da PDF/Foto tramite Gemini API (/api/parse-pdf) con compressione immagini client-side.

Sync offline-first su /api/sync: aggiorna l'endpoint per leggere/scrivere su clients + workout_plans (is_active = true) + client_progress tramite client_code_hash, mantenendo identico il contratto JSON lato frontend e zero rotture con localStorage.

4. DASHBOARD PERSONAL TRAINER (admin/) — LAYOUT GLASSMORPHISM, OMONE INTERATTIVO & LIBRERIA ESERCIZI
4.1 Design System & Layout Principale (Dashboard)
La Dashboard PT adotta uno stile dark floating glassmorphism pulito (pannelli in vetro scuro traslucido con backdrop-filter: blur(...) e bordi 1px sottili su sfondo charcoal profondo, zero effetti eccessivi):

Barra superiore flottante: singolo logo geometrico A + AVANGUARD PT a sinistra, barra di ricerca globale a pillola (Cerca clienti, esercizi, schede...), campanella notifiche e pillola profilo PT a destra.

Dock verticale slim flottante a sinistra (Desktop): barra verticale stretta con sole icone (con tooltip): Dashboard, Esercizi, Archivio, Calendario, + (Crea nuovo utente, accent giallo opaco), Impostazioni. Su Mobile si trasforma automaticamente in bottom nav nativa.

Canvas centrale aperto — Corpo Anatomico Interattivo (body-map.js):

Al centro dello spazio aperto campeggia una figura anatomica umana vettoriale SVG inline (stile dark matte grafite/charcoal, zero dipendenze esterne, zero WebGL/3D pesante) con switch Fronte / Retro sul lato destro del canvas.

Comportamento singolo muscolo: di default tutti i muscoli restano scuri e neutri; al passaggio del mouse (o tap su mobile) su un distretto muscolare, si illumina di rosso cremisi (glow CSS) SOLO quel singolo gruppo muscolare e compare accanto una pillola flottante traslucida rosso-illuminata: es. Pettorali · 18 esercizi → (conteggio dinamico = esercizi base + custom visibili per quel muscolo).

Cliccando sul muscolo (o sulla pillola) si apre direttamente la Pagina Libreria Esercizi filtrata su quel distretto muscolare.

Colonna destra (3 card glass impilate):

Panoramica Mese: griglia 2×2 con i 4 KPI reali (Schede mese, In scadenza, Incasso mese €, Da saldare €).

Banner compatto di urgenza: evidenzia la prima scheda in scadenza oggi/questa settimana (cliccabile per aprire il profilo cliente).

Da Ricontattare: lista compatta clienti con scadenza vicina o saldo aperto, badge Privato / Studio / Online e toggle rapido Saldata.

Fascia inferiore (2 card glass affiancate a sinistra/centro):

Tipologia Clienti: grafico a ciambella SVG leggero con totale clienti attivi al centro e percentuali (Privato, Studio, Online).

Incassi Mensili: grafico a barre verticali SVG degli ultimi mesi.

4.2 Pagina Libreria Esercizi & Esercizi Custom PT (exercises.js + api/exercises.js)
Quando il PT clicca un muscolo sull'omone (o l'icona Esercizi nel dock):

Intestazione: nome del distretto muscolare selezionato (con mini selettore per cambiare muscolo o tornare alla Dashboard), filtri per attrezzatura/difficoltà, ricerca testuale e pulsante giallo + Aggiungi esercizio.

Catalogo fuso (Base + Custom):

Carica data/exercises-base.json (almeno 60–100 esercizi fondamentali in italiano distribuiti su tutti i 12 gruppi muscolari, completi di attrezzatura, esecuzione, cues tecnici e muscoli secondari) e lo unisce ai record restituiti da GET /api/exercises?muscle=<slug>.

Ogni card esercizio mostra: nome, muscolo primario + secondari, attrezzatura, spiegazione tecnica espandibile, link video opzionale (se presente) e pulsante rapido "Copia / Inserisci in scheda".

Creazione & Attribuzione PT (Aggiunto da [Nome PT]):

Il pulsante + Aggiungi esercizio apre una modale con: Nome esercizio, Muscolo primario (precompilato se arrivo da un muscolo), Muscoli secondari, Attrezzatura, Difficoltà, Spiegazione / Esecuzione, Note tecniche (cues), Link video YouTube opzionale, toggle Condividi con altri PT (default attivo).

Su ogni esercizio creato da un PT compare un badge ben visibile: Aggiunto da [Nome PT] (es. Aggiunto da Dario), popolato dal server tramite JOIN su trainers.name.

Solo il PT autore (is_owner === true) vede i pulsanti Modifica ed Elimina sull'esercizio custom; gli altri PT (se is_shared = true) lo vedono in sola lettura con il badge dell'autore.

4.3 Altre Viste Admin PT (complete e invariate nei flussi)
Archivio (archive.js): lista clienti filtrabile (Privato/Studio/Online, Da saldare) + dettaglio cliente con scheda attiva, storico schede, client_code_hint, rigenerazione codice con modale one-time, note private e pulsante Nuova scheda.

Editor Nuova Scheda (plan-editor.js + plan-pdf.js): split-screen 50/50 su desktop (sinistra anteprima live con switch App / PDF, destra pannello segreto PT con Privato / Studio / Online, prezzo nascosto in Studio, spunta Saldata, data ricontatto + editor giorni/esercizi). Integrare un pulsante "Scegli da libreria" accanto a "Aggiungi esercizio" per pescare direttamente esercizi base o custom (o dal mini-selettore muscolare) + import AI PDF/foto + export PDF pulito jsPDF.

Calendario (calendar.js): griglia mensile Lun–Dom stile Supershift con multi-turno sovrapposto per giorno, pannello Turni in modalità pennello rapido, rotazioni su più settimane, micro-indicatori scadenze schede clienti, pannello Riepilogo mese (ore lavorate, conteggio turni, stima incasso) ed Esporta PDF.

5. ORDINE DI IMPLEMENTAZIONE OBBLIGATORIO (FASI)
Segui rigorosamente questa sequenza:

FASE 1 — Schema Database (supabase/schema.sql): scrivi lo schema SQL completo di tabelle (trainers, clients, workout_plans, client_progress, shift_templates, shift_entries, custom_exercises), vincoli CHECK, indici (incluso indice parziale univoco per 1 scheda attiva per cliente) e ENABLE ROW LEVEL SECURITY su tutte le tabelle con 0 policy pubbliche. Non toccare gym_sync.

FASE 2 — Refactoring App Client (client/): riorganizza ver2.0/ nei moduli CSS/JS/API di client/, aggiorna client/api/sync.js sul nuovo schema relazionale con hashing HMAC-SHA256 e aggiorna sw.js.

FASE 3 — Backend Admin PT (admin/api/*): implementa _lib/db.js, _lib/crypto.js, auth.js, dashboard.js, clients.js, plans.js, shifts.js, exercises.js (con JOIN su trainers.name per created_by_name e controllo ownership su PUT/DELETE) e parse-pdf.js.

FASE 4 — Frontend Admin PT (admin/): costruisci data/exercises-base.json, la Dashboard glassmorphism con l'omone SVG interattivo a singolo muscolo rosso (body-map.js), la pagina Libreria Esercizi con aggiunta custom e badge Aggiunto da [Nome PT] (exercises.js), l'Archivio, l'Editor Nuova Scheda 50/50 + PDF e il Calendario Supershift, più manifest.json e sw.js.

FASE 5 — Verifica & Checklist Deploy: riepiloga le variabili d'ambiente Vercel per i 2 progetti, i passaggi di test su un PT di prova e la verifica isolamento dati/sicurezza.

FASE 6 (ULTIMA COSA) — Migrazione Dati (supabase/migrate_from_gym_sync.js): scrivi lo script Node idempotente (ON CONFLICT) che legge gym_sync in sola lettura, crea il primo trainer da ADMIN_CODE, migra codici hashati, schede attive e progressi nelle nuove tabelle, e lascia intatta gym_sync come backup. Fornisci il comando di esecuzione dry-run e reale solo a questo punto finale.

---

### Due note rapide prima che lo lanci
* **SVG dell'omone:** quando arrivi alla Fase 4, se l'AI genera un SVG troppo stilizzato/geometrico, puoi sempre sostituire il solo markup dentro `admin/js/body-map.js` con i path SVG pronti di `vulovix/body-muscles` mantenendo intatti gli ID dei 12 gruppi muscolari (`chest`, `back`, `shoulders`, `biceps`, `triceps`, `forearms`, `abs`, `quads`, `hamstrings`, `glutes`, `calves`, `traps`) — il resto della logica (glow rosso, pillola, pagina esercizi e DB custom) continuerà a funzionare senza cambiare una riga.
* **Condivisione esercizi custom:** nel prompt ho messo `is_shared BOOLEAN DEFAULT true` con un toggle nella modale. Se invece vuoi che gli esercizi creati da un PT siano visibili **solo** a lui (o sempre a tutti senza toggle), ti basta cambiare quella riga nella Fase 1/4.