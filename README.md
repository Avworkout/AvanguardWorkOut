<div align="center">

<img src="admin/assets/logo.svg" alt="Avanguard" width="96" />

# AVANGUARD

**Il sistema di allenamento per Personal Trainer e atleti.**
Il PT costruisce la scheda, l'atleta la esegue in palestra, anche offline. Tutto resta sincronizzato.

![PWA](https://img.shields.io/badge/PWA-installabile-f5b301?style=flat-square)
![Vanilla JS](https://img.shields.io/badge/Vanilla_JS-zero_dipendenze-f5b301?style=flat-square)
![Offline](https://img.shields.io/badge/Offline-first-22c55e?style=flat-square)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3ecf8e?style=flat-square)
![Vercel](https://img.shields.io/badge/Deploy-Vercel-000?style=flat-square)

</div>

---

Avanguard è fatto da **due PWA indipendenti** che condividono lo stesso database Supabase:

| App | Per chi | Cosa fa |
|---|---|---|
| [`admin/`](admin) | Il Personal Trainer | Clienti, schede, libreria esercizi, calendario turni, attività |
| [`client/`](client) | L'atleta | Legge la scheda, registra serie e carichi, peso corporeo, segnalazioni al coach |

Nessun signup, nessuna password: si entra con un **codice personale**. Il PT riceve il suo codice, l'atleta riceve quello generato dal PT.

---

## App Admin: la dashboard del Personal Trainer

### Dashboard

Colpo d'occhio su tutto: attività da fare, incassi del mese, schede in scadenza, clienti che non si allenano da giorni (con link diretto a WhatsApp) e segnalazioni degli atleti sugli esercizi.

![Dashboard admin](docs/screenshots/admin-dashboard.png)

- **Kanban attività** con priorità (To Do / Fatte)
- **KPI del mese**: schede create, scadenze, incasso, importi da saldare
- **Incassi mensili** degli ultimi 6 mesi e ripartizione per canale (privato, studio, online)
- **Da ricontattare**: chi ha una scheda attiva ma non sincronizza da 7+ giorni
- **Segnalazioni**: l'atleta tocca la faccina su un esercizio, il PT lo vede qui e lo risolve

### Archivio clienti

Ogni cliente ha il suo profilo, il codice di sincronizzazione, lo storico delle schede e lo stato di pagamento. I pallini colorati dicono subito chi è attivo, chi sta per scadere e chi è sparito.

![Archivio clienti](docs/screenshots/admin-archive.png)

- Filtri per canale (**Privato / Studio / Online**) e per **da saldare**
- Ricerca per nome, telefono, note o titolo della scheda
- Rinnovo scheda in un click, rinvio della scadenza di 7 o 14 giorni
- Codice di accesso generato in automatico (nel database resta solo l'hash)

### Editor schede

Costruisci schede da 1 a 12 settimane con progressione settimana per settimana. L'anteprima live mostra esattamente quello che vedrà l'atleta nell'app, nel PDF e sui muscoli allenati.

![Editor schede](docs/screenshots/admin-plan-editor.png)

- **Progressione a cascata**: cambi una settimana e il valore si propaga alle successive
- **Importa PDF / Foto**: l'AI (Gemini) legge una scheda esistente e la trasforma in dati strutturali
- **Template** riutilizzabili e duplicazione dei giorni
- **Esporta PDF** con il logo del coach
- **Segnalazioni** e scheda precedente consultabili direttamente dall'editor

### Libreria esercizi

Oltre 180 esercizi già pronti, divisi per gruppo muscolare, attrezzatura e difficoltà, con descrizione e note tecniche. Ogni PT può aggiungere i propri esercizi e condividerli con gli altri.

![Libreria esercizi](docs/screenshots/admin-exercises.png)

### Calendario turni

Pianifica turni di lavoro, sedute con i clienti e scadenze delle schede in una vista giorno, settimana o mese. Il riepilogo calcola ore lavorate e stima del compenso.

![Calendario turni](docs/screenshots/admin-calendar.png)

- Tipologie di turno personalizzabili (colore, orari, pausa, tariffa oraria o fissa)
- **Rotazioni** automatiche e vista **Feriali**
- Marcatori delle scadenze di ricontatto sulle schede attive
- Esportazione PDF del calendario

---

## App Client: l'allenamento in tasca

Pensata per essere usata in palestra, con una mano, tra una serie e l'altra. Funziona **offline** e sincronizza appena torna la connessione.

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/screenshots/client-landing.png" alt="Accesso" /><br /><sub><b>Accesso</b><br />Basta il codice del PT</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/client-workout.png" alt="Scheda" /><br /><sub><b>Scheda</b><br />Serie, carichi, timer</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/client-weight.png" alt="Peso" /><br /><sub><b>Peso</b><br />Trend e obiettivo</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/client-report.png" alt="Report" /><br /><sub><b>Report</b><br />1RM e avvicinamento</sub></td>
  </tr>
</table>

- **Scheda**: un giorno alla volta, con target, recuperi e carichi precedenti. L'app suggerisce **"Aumenta il carico"** quando hai completato la progressione
- **Timer di recupero** con regolazione al volo (±15s)
- **Modalità Focus** per vedere un solo esercizio per volta
- **Segnalazioni**: un tocco per dire al coach che un esercizio ti dà fastidio o è troppo pesante
- **Peso corporeo** settimanale con grafico e obiettivo
- **Calcolatore** della massimale stimata (formula di Epley) e delle serie di avvicinamento
- **Esporta** le progressioni in PDF o Markdown
- **Temi** colore, modalità chiara/scura e sfondi personalizzabili
- **Più schede attive** contemporaneamente: ognuna appare come un profilo separato

---

## Come funziona la sincronizzazione

Ogni dato ha **un solo proprietario**, così non ci sono mai conflitti.

| Dati | Proprietario | Regola |
|---|---|---|
| Schede (`workout_plans`), logo e nome del coach | **Il PT** | L'app client li legge e sovrascrive sempre la copia locale |
| Carichi, serie, peso, segnalazioni (`client_progress`, `exercise_feedback`) | **L'atleta** | Vince la modifica più recente (timestamp in ms + flag locale "da sincronizzare") |

Se il PT revoca un codice, l'app dell'atleta riceve un `401` e cancella i dati locali.

---

## Architettura

```
AvanguardWorkOut/
├── admin/                 App del trainer (root Vercel autonoma)
│   ├── api/               Funzioni serverless (auth, clients, plans, shifts, ...)
│   │   └── _lib/          Supabase, hashing, auth, rate limit
│   ├── js/                Moduli ES nativi (entry: main.js)
│   ├── css/
│   ├── data/              exercises-base.json (libreria predefinita)
│   └── sw.js              Service worker
├── client/                App dell'atleta (root Vercel autonoma)
│   ├── api/sync.js        Unico endpoint: GET stato, POST progressi
│   ├── js/
│   └── sw.js
└── docs/screenshots/
```

- **Zero dipendenze npm**: JavaScript puro, Node 18+ con `fetch` nativo, nessuno step di build
- **Il browser non parla mai con Supabase**: ogni funzione usa la service-role key e l'isolamento tra i trainer vive nelle query (`trainer_id` per l'admin, `client_id` per il client)
- **Autenticazione a codice**: nel database è salvato solo l'HMAC-SHA256 del codice, con un pepper lato server
- **PWA offline-first**: service worker cache-first con aggiornamento in background

---

## Avvio in locale

Le cartelle `api/` sono funzioni serverless Vercel, quindi servono due terminali, uno per app:

```bash
cd admin  && vercel dev    # dashboard del PT
cd client && vercel dev    # app dell'atleta
```

Un semplice server statico mostra l'interfaccia, ma tutte le chiamate `/api/*` falliscono.

Test (Node 22.12+, senza installare nulla), dalla cartella principale:

```bash
node --test
```

Controllo sintassi di un file:

```bash
node --check admin/api/plans.js
```

### Variabili d'ambiente

| Variabile | Usata da | Note |
|---|---|---|
| `SUPABASE_URL` | admin, client | |
| `SUPABASE_SERVICE_ROLE_KEY` | admin, client | Solo lato server, mai nel browser |
| `CODE_HASH_PEPPER` | admin, client | **Deve essere identico** nelle due app |
| `GEMINI_API_KEY` | admin | Per l'importazione AI delle schede |
| `GEMINI_MODEL` | admin | Opzionale |
| `COACH_DEFAULT_NAME` | client | Opzionale, nome del coach di ripiego |

Il database non è nel repository. Le tabelle usate sono: `trainers`, `clients`, `workout_plans`, `client_progress`, `exercise_feedback`, `custom_exercises`, `plan_templates`, `shift_templates`, `shift_entries`, `trainer_tasks`. I trainer si creano a mano sul database: non esiste un signup.

---

## Deploy

Ogni app è un progetto Vercel separato con la propria cartella come root (`admin/` e `client/`). Dopo ogni modifica al front-end ricordati di **aumentare `CACHE_NAME`** nel relativo `sw.js`, altrimenti le PWA già installate continuano a girare con il codice vecchio.

---

<div align="center">
<sub>Gli screenshot in questo README usano dati di esempio.</sub>
</div>
