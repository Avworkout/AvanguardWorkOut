# Piano: sezione "Segnalazioni" nel builder schede

## Cosa deve fare

- Il cliente segnala un esercizio con la faccina triste e un motivo a testo libero. Può correggerlo o rimuoverlo quando ci ripensa.
- Il PT riceve la notifica. Con "✓ Visto" la toglie dal Centro Notifiche.
- Nel builder, la sezione **Segnalazioni** mostra le segnalazioni della scheda, **anche quelle già viste**.
- La sincronizzazione non cancella mai una segnalazione di sua iniziativa: la rimuove solo un "Rimuovi" del cliente.

**Fuori scopo:** tag rapidi, sostituzione esercizio, risposta al cliente, storico sgraditi, notifiche push.

## Cosa esiste già

| Parte | Stato |
|---|---|
| Faccina, modale con testo, "Invia al Coach", "Rimuovi" | Già presente, l'interfaccia non cambia |
| Tabella `exercise_feedback` con `plan_id` (legame con la scheda) | Già presente |
| Notifica nel Centro Notifiche e "✓ Visto" (`is_resolved = true`) | Già presente, manca il nome della scheda |
| Sezione Segnalazioni nel builder | Da creare |

## Riepilogo tecnico

### Modello dati

Nessuna modifica al database. "Vista" resta `is_resolved`: nasconde la notifica ma non la riga.

Lo schema non è nel repo, quindi va controllato a mano su Supabase se eliminando una scheda si eliminano anche le sue segnalazioni.

### Sincronizzazione (la correzione necessaria)

Oggi il cliente invia **tutte** le sue segnalazioni e il server cancella quelle che non trova nell'elenco. Un dispositivo non aggiornato, salvando un carico, può quindi cancellare quelle fatte su un altro.

Nuovo comportamento: il cliente invia **solo le azioni fatte su quel dispositivo**.

- `appState.pendingDislikes`: coda locale, per chiave, di azioni `upsert` o `remove` con data e ora. Sopravvive a offline e riavvii.
- `POST /api/sync` riceve `dislikeChanges`. Applica un `upsert` solo se più recente della riga esistente; applica un `remove` solo su richiesta esplicita e solo se la riga non è stata modificata dopo.
- La coda si svuota solo dopo conferma del server. Oggi un errore sulle segnalazioni viene ignorato e la risposta è comunque positiva: dovrà restituire errore.
- Scaricando dal cloud, le azioni ancora in coda si riapplicano sopra i dati ricevuti.
- Le app cliente non ancora aggiornate inviano il vecchio elenco: il server lo usa solo per aggiungere o aggiornare, mai per cancellare. Finché non si aggiornano, il loro "Rimuovi" non ha effetto.

### Notifiche (PT)

Resta il controllo ogni 20 secondi ad app aperta. La notifica aggiunge il nome della scheda:
`Scheda 3 - Marco · Giorno 1 · Panca Piana: "mi fa male la spalla"`.

Se il cliente modifica il motivo di una segnalazione già vista, la notifica ricompare (comportamento attuale, da mantenere).

### Builder (PT)

Quinto selettore accanto ad App, PDF, Muscoli e Precedente, con il numero di segnalazioni:

```
[ App ] [ PDF ] [ Muscoli ] [ Precedente ] [ Segnalazioni 2 ]

Giorno 1 · Panca Piana Bilanciere          12/12
"Mi dà fastidio alla spalla"
```

| Modalità | Scheda di riferimento |
|---|---|
| Modifica | La scheda aperta |
| Crea, da rinnovo | La scheda da cui si rinnova |
| Crea, da zero | L'ultima scheda creata per quel cliente |

- Il titolo della scheda di riferimento è indicato in cima all'elenco.
- L'elenco è di sola lettura, ordinato dalla più recente. Nessun pulsante per rimuovere.
- Il numero conta tutte le segnalazioni in elenco, viste o no.
- Lettura tramite `GET /api/plans?feedback_plan_id=<id>`, filtrata per `trainer_id` e `plan_id`.
- I dati si ricaricano all'apertura del builder e della sezione.

## Migliorie estetiche

| Modifica | Motivo |
|---|---|
| La nuova sezione usa le card, il selettore e il badge già presenti, con la palette attuale | Deve sembrare parte del builder |
| Il selettore va su una seconda riga se la colonna è stretta | Con cinque voci rischia di uscire dalla colonna, soprattutto su telefono |

Nessun'altra modifica estetica.

## Migliorie funzionali

1. Sezione Segnalazioni nel builder, in modifica e in creazione.
2. Segnalazioni conservate anche dopo "✓ Visto".
3. Sincronizzazione che non cancella senza un "Rimuovi" esplicito.
4. Nome della scheda nella notifica.

## Passi di implementazione

1. **Server cliente** (`client/api/sync.js`): accettare `dislikeChanges`, togliere la cancellazione per differenza, segnalare gli errori di scrittura, gestire il vecchio formato. Va pubblicato per primo.
2. **App cliente:** coda `pendingDislikes` (`state.js`), registrazione delle azioni in salvataggio e rimozione (`workout.js`), invio, svuotamento e riapplicazione (`sync.js`). La coda va inviata anche quando vince lo stato del cloud.
3. **API PT:** lettura delle segnalazioni per scheda (`admin/api/plans.js`).
4. **Builder:** selettore e badge (`index.html`), scheda di riferimento e vista (`plan-editor.js`, `state.js`), `api.js`, CSS.
5. **Notifica:** nome della scheda (`admin/api/dashboard.js`, `admin/js/dashboard.js`).
6. **Cache:** aumentare `CACHE_NAME` in `client/sw.js` e `admin/sw.js`.
7. **Verifica manuale** (non esistono test automatici):
   - "✓ Visto": la notifica sparisce, la segnalazione resta nel builder.
   - Modifica, rinnovo e creazione da zero mostrano la scheda giusta.
   - Due dispositivi: salvare un carico sul secondo non cancella la segnalazione del primo.
   - "Rimuovi" offline, poi online: la segnalazione sparisce e non ritorna.
   - Un secondo dispositivo non aggiornato non fa ricomparire una segnalazione rimossa.

## Problema noto, non incluso

Applicando l'editor testuale a una scheda esistente, giorni ed esercizi ricevono id nuovi e il cliente perde il collegamento con i carichi già registrati. Le segnalazioni restano visibili nel builder, perché sono legate alla scheda, ma sull'app cliente la faccina non risulta più attiva su quegli esercizi.
