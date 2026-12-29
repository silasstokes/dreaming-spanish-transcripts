#!/usr/bin/env python3
"""Generates _locales/<lang>/messages.json from the table below.

To add a language: add its code to LANGS and a translation to every row, then run
    python3 tools/build_locales.py
Placeholders: $1 … $9 are filled in by the code (numbers are already formatted).
"""

import json
import re
from pathlib import Path

LANGS = ["en", "es", "fr"]

# key: (description, en, es, fr)
STRINGS = {
    # --- store / manifest ---
    "extName": ("Extension name", "Transcripts for Dreaming", "Transcripciones para Dreaming", "Transcriptions pour Dreaming"),
    "extDescription": ("Store description (132 chars max)",
        "Transcripts and new-word lists for Dreaming Spanish and French videos: copy, print or export them, plus a theater mode. Unofficial.",
        "Transcripciones y palabras nuevas de los videos de Dreaming Spanish y French: cópialas, imprímelas o expórtalas. No oficial.",
        "Transcriptions et listes de mots nouveaux des vidéos Dreaming Spanish et French : copiez, imprimez ou exportez-les. Non officiel."),
    "actionTitle": ("Toolbar button tooltip", "Transcripts for Dreaming", "Transcripciones para Dreaming", "Transcriptions pour Dreaming"),

    # --- watch page menu ---
    "btnTranscript": ("Button on a video page", "Transcript", "Transcripción", "Transcription"),
    "menuHeading": ("Menu heading", "This video's transcript", "Transcripción de este video", "Transcription de cette vidéo"),
    "menuLoading": ("While loading", "Loading…", "Cargando…", "Chargement…"),
    "copyTranscript": ("Menu item", "Copy transcript", "Copiar transcripción", "Copier la transcription"),
    "openTranscript": ("Menu item", "Open transcript", "Abrir transcripción", "Ouvrir la transcription"),
    "exportTranscript": ("Menu item that shows the formats", "Export transcript", "Exportar transcripción", "Exporter la transcription"),
    "formatPdf": ("Export format", "PDF", "PDF", "PDF"),
    "formatHtml": ("Export format", "Web page", "Página web", "Page web"),
    "formatTxt": ("Export format", "Plain text", "Texto sin formato", "Texte brut"),
    "formatMd": ("Export format", "Markdown", "Markdown", "Markdown"),

    # --- browse page selection mode ---
    "selectMultiple": ("Button on the browse page", "Transcribe multiple videos", "Transcribir varios videos", "Transcrire plusieurs vidéos"),
    "selectHint": ("Shown while selecting", "Tap videos to select them", "Toca los videos para seleccionarlos", "Touchez les vidéos pour les sélectionner"),
    "selectNone": ("Action bar, nothing selected", "Select videos", "Selecciona videos", "Sélectionnez des vidéos"),
    "selectedCount": ("$1 = number of videos", "$1 selected", "$1 seleccionados", "$1 sélectionnées"),
    "selectedCountOne": ("Exactly one video", "$1 selected", "$1 seleccionado", "$1 sélectionnée"),
    "fetchingProgress": ("$1 = current, $2 = total", "Getting transcript $1 of $2…", "Obteniendo transcripción $1 de $2…", "Récupération de la transcription $1 sur $2…"),
    "actionCopy": ("Button", "Copy", "Copiar", "Copier"),
    "actionOpen": ("Button", "Open", "Abrir", "Ouvrir"),
    "actionExport": ("Button", "Export", "Exportar", "Exporter"),
    "cancel": ("Button", "Cancel", "Cancelar", "Annuler"),
    "back": ("Back button label", "Back", "Atrás", "Retour"),

    # --- browse page "Transcribe next N min" ---
    "nextButton": ("$1 = a length like \"60 min\"", "Transcribe next $1", "Transcribir los próximos $1", "Transcrire les $1 suivantes"),
    "durHours": ("$1 = number of hours", "$1 hr", "$1 h", "$1 h"),
    "durationLabel": ("Text field, read by screen readers", "Length of time", "Duración", "Durée"),
    "durationHint": ("Tooltip on the text field", "Type a length like 45 min, 1 hr, 1.5h or 1h 30m", "Escribe una duración como 45 min, 1 h, 1,5 h o 1 h 30 min", "Saisissez une durée comme 45 min, 1 h, 1,5 h ou 1 h 30"),
    "errDuration": ("Error", "Type a length of time, like 45 min, 1 hr or 1h 30m (up to 12 hours).", "Escribe una duración, como 45 min, 1 h o 1 h 30 min (hasta 12 horas).", "Saisissez une durée, comme 45 min, 1 h ou 1 h 30 (jusqu'à 12 heures)."),
    "nextMenuTitle": ("Menu heading; $1 = a length like \"60 min\"", "Your next $1 in this list", "Tus próximos $1 de esta lista", "Vos $1 suivantes dans cette liste"),
    "nextFollowsFilters": ("Menu note", "Follows your filters and sort order", "Sigue tus filtros y tu orden", "Selon vos filtres et votre tri"),
    "nextShort": ("Not enough videos; $1 = a length like \"42 min\"", "Only $1 of unwatched videos in this list", "Solo hay $1 de videos sin ver en esta lista", "Seulement $1 de vidéos non regardées dans cette liste"),
    "stillsProgress": ("$1 = current, $2 = total", "Adding still $1 of $2…", "Añadiendo imagen $1 de $2…", "Ajout de l'image $1 sur $2…"),

    # --- toasts and errors ---
    "toastCopied": ("$1 = word count", "Copied $1 words", "Se copiaron $1 palabras", "$1 mots copiés"),
    "toastOpened": ("After opening the transcript tab", "Transcript opened in a new tab", "Transcripción abierta en una pestaña nueva", "Transcription ouverte dans un nouvel onglet"),
    "toastDownloaded": ("After a download starts", "Download started", "Descarga iniciada", "Téléchargement lancé"),
    "errNotLoggedIn": ("Error", "Log in to Dreaming in this tab, then try again.", "Inicia sesión en Dreaming en esta pestaña y vuelve a intentarlo.", "Connectez-vous à Dreaming dans cet onglet, puis réessayez."),
    "errNetwork": ("Error", "Couldn't reach Dreaming. Check your connection.", "No se pudo conectar con Dreaming. Revisa tu conexión.", "Impossible de joindre Dreaming. Vérifiez votre connexion."),
    "errNoMatches": ("Error", "No unwatched videos in this list.", "No hay videos sin ver en esta lista.", "Aucune vidéo non regardée dans cette liste."),
    "errCopyFailed": ("Error", "Couldn't copy here, so the transcript opened in a new tab. Use Copy there.", "No se pudo copiar aquí; la transcripción se abrió en una pestaña nueva. Usa Copiar allí.", "Copie impossible ici : la transcription s'est ouverte dans un nouvel onglet. Utilisez Copier."),
    "errCopyFailedPage": ("Error", "Couldn't copy. Click the page, then try again.", "No se pudo copiar. Haz clic en la página y vuelve a intentarlo.", "Copie impossible. Cliquez sur la page, puis réessayez."),
    "errGeneric": ("$1 = technical detail", "Something went wrong ($1).", "Algo salió mal ($1).", "Une erreur s'est produite ($1)."),
    "errJobMissing": ("Transcript tab opened without data", "This transcript is no longer available. Create it again from Dreaming.", "Esta transcripción ya no está disponible. Vuelve a crearla desde Dreaming.", "Cette transcription n'est plus disponible. Recréez-la depuis Dreaming."),

    # --- the transcript document ---
    "docWords": ("$1 = number", "$1 words", "$1 palabras", "$1 mots"),
    "docVideos": ("$1 = number", "$1 videos", "$1 videos", "$1 vidéos"),
    "docVideosOne": ("Exactly one video", "$1 video", "$1 video", "$1 vidéo"),
    "docWordsOne": ("Exactly one word", "$1 word", "$1 palabra", "$1 mot"),
    "docMinutes": ("$1 = number", "$1 min", "$1 min", "$1 min"),
    "docSeconds": ("$1 = number", "$1 sec", "$1 s", "$1 s"),
    "docTitleNext": ("$1 = minutes, $2 = date", "Next $1 minutes · $2", "Próximos $1 minutos · $2", "$1 prochaines minutes · $2"),
    "docTitleSelection": ("$1 = date", "Selected videos · $1", "Videos seleccionados · $1", "Vidéos sélectionnées · $1"),
    "docStoppedAt": ("Followed by a time like 2:41", "You stopped at", "Te quedaste en", "Vous vous êtes arrêté à"),
    "docOpenOnDreaming": ("Link", "open on Dreaming", "abrir en Dreaming", "ouvrir sur Dreaming"),
    "docNoSubtitles": ("Video has no subtitles", "No subtitles for this video.", "Este video no tiene subtítulos.", "Pas de sous-titres pour cette vidéo."),
    "level_superbeginner": ("Level", "Superbeginner", "Superprincipiante", "Super débutant"),
    "level_beginner": ("Level", "Beginner", "Principiante", "Débutant"),
    "level_intermediate": ("Level", "Intermediate", "Intermedio", "Intermédiaire"),
    "level_advanced": ("Level", "Advanced", "Avanzado", "Avancé"),

    # --- transcript page ---
    "saveAsPdf": ("Button", "Save as PDF", "Guardar como PDF", "Enregistrer en PDF"),
    "pdfTip": ("Shown with the print dialog",
        "In the print dialog choose “Save as PDF”. Turn off “Headers and footers” for a clean page.",
        "En el diálogo de impresión elige “Guardar como PDF”. Desactiva “Encabezados y pies de página” para una página limpia.",
        "Dans la fenêtre d'impression, choisissez « Enregistrer au format PDF ». Désactivez « En-têtes et pieds de page »."),

    # --- popup ---
    "popupUnofficial": ("Under the name", "Unofficial · not made by Dreaming", "No oficial · no es de Dreaming", "Non officiel · non créé par Dreaming"),
    "popupNextTitle": ("Heading", "Transcribe your next videos", "Transcribe tus próximos videos", "Transcrivez vos prochaines vidéos"),
    "popupNextHint": ("Explains where the feature is",
        "On Dreaming's Browse page, use “Transcribe next …” under the filters. It follows the filters and sort order you chose there.",
        "En la página Browse de Dreaming, usa “Transcribir los próximos …” debajo de los filtros. Sigue los filtros y el orden que elegiste allí.",
        "Sur la page Browse de Dreaming, utilisez « Transcrire les … suivantes » sous les filtres. Elle suit les filtres et le tri choisis."),
    "popupGoBrowse": ("Button", "Go to the Browse page", "Ir a la página Browse", "Aller à la page Browse"),
    "settingsTitle": ("Heading", "Settings", "Ajustes", "Paramètres"),
    "settingStills": ("Switch", "Add video stills", "Añadir imágenes del video", "Ajouter des images de la vidéo"),
    "settingStillsHint": ("Under the switch",
        "A frame from the video every so often, in PDF, web page and Open. Takes a little longer.",
        "Un fotograma del video cada cierto tiempo, en PDF, página web y Abrir. Tarda un poco más.",
        "Une image de la vidéo de temps en temps, en PDF, page web et Ouvrir. Un peu plus long."),
    "theaterMode": ("Watch page button and popup switch", "Theater mode", "Modo cine", "Mode cinéma"),
    "settingTheaterHint": ("Under the switch",
        "A bigger video: the menu on the left shrinks to icons and the playlist moves below. Also a button next to the video.",
        "Un video más grande: el menú de la izquierda se reduce a iconos y la lista pasa abajo. También hay un botón junto al video.",
        "Une vidéo plus grande : le menu de gauche se réduit aux icônes et la playlist passe dessous. Aussi un bouton près de la vidéo."),
    "settingStillGap": ("Label for the choices 15 s / 30 s / 1 min / 2 min", "One still every", "Una imagen cada", "Une image toutes les"),
    "popupLastExport": ("$1 = date and time", "Last export: $1", "Última exportación: $1", "Dernier export : $1"),

    # --- copy with a prompt ---
    "settingPrompt": ("Switch", "Copy with a prompt", "Copiar con una instrucción", "Copier avec une consigne"),
    "settingPromptHint": ("Under the switch",
        "Adds “Copy transcript with prompt” to the menus. Paste it into ChatGPT, Claude or another AI chat to talk about the video or get quizzed.",
        "Añade “Copiar transcripción con instrucción” a los menús. Pégala en ChatGPT, Claude u otro chat de IA para conversar sobre el video o hacer un examen.",
        "Ajoute « Copier la transcription avec consigne » aux menus. Collez-la dans ChatGPT, Claude ou un autre chat IA pour discuter de la vidéo ou être interrogé."),
    "promptLabel": ("Label of the prompt picker", "Prompt", "Instrucción", "Consigne"),
    "promptEditHint": ("Under the prompt text",
        "Edit the text to write your own (saved as Custom). The transcript is pasted after it.",
        "Edita el texto para escribir la tuya (se guarda como Personalizada). La transcripción va después.",
        "Modifiez le texte pour écrire la vôtre (enregistrée comme Personnalisée). La transcription est collée après."),
    "promptName_quiz": ("Prompt preset", "Quiz me", "Hazme un examen", "Interroge-moi"),
    "promptName_chat": ("Prompt preset", "Talk with me about it", "Conversa conmigo sobre el tema", "Discute avec moi du sujet"),
    "promptName_vocab": ("Prompt preset", "Key vocabulary", "Vocabulario clave", "Vocabulaire clé"),
    "promptName_summary": ("Prompt preset", "Simple summary", "Resumen sencillo", "Résumé simple"),
    "promptName_custom": ("Prompt preset", "Custom", "Personalizada", "Personnalisée"),
    "langIn_es": ("Language name inside a sentence", "Spanish", "español", "espagnol"),
    "langIn_fr": ("Language name inside a sentence", "French", "francés", "français"),
    "prompt_quiz": ("Built-in prompt; $1 = the video's language inside a sentence",
        "Here is the transcript of a $1 video I watched to practice my $1. Quiz me on it: ask me one question at a time in $1, wait for my answer, then tell me if I was right and gently correct my $1. Keep the questions at the level of the video.",
        "Esta es la transcripción de un video en $1 que vi para practicar mi $1. Hazme un examen: hazme una pregunta a la vez en $1, espera mi respuesta y luego dime si acerté y corrige mi $1 con amabilidad. Mantén las preguntas al nivel del video.",
        "Voici la transcription d'une vidéo en $1 que j'ai regardée pour pratiquer mon $1. Interroge-moi dessus : pose-moi une question à la fois en $1, attends ma réponse, puis dis-moi si j'ai raison et corrige gentiment mon $1. Garde les questions au niveau de la vidéo."),
    "prompt_chat": ("Built-in prompt; $1 = the video's language inside a sentence",
        "Here is the transcript of a $1 video I watched. Let's have a conversation in $1 about its topic. Ask me about my own opinions and experiences, one question at a time, and keep your $1 at the level of the video. If I make a mistake, repeat my sentence back correctly before you reply.",
        "Esta es la transcripción de un video en $1 que vi. Conversemos en $1 sobre su tema. Pregúntame por mis opiniones y experiencias, una pregunta a la vez, y usa un $1 al nivel del video. Si me equivoco, repite mi frase corregida antes de responder.",
        "Voici la transcription d'une vidéo en $1 que j'ai regardée. Discutons en $1 de son sujet. Pose-moi des questions sur mes opinions et mes expériences, une à la fois, et garde ton $1 au niveau de la vidéo. Si je fais une erreur, répète ma phrase corrigée avant de répondre."),
    "prompt_vocab": ("Built-in prompt; $1 = the video's language inside a sentence",
        "Here is the transcript of a $1 video I watched. Pick the 15 words or phrases from it that are most useful for a learner. For each one, give the meaning in English, the sentence from the video, and one new example sentence.",
        "Esta es la transcripción de un video en $1 que vi. Elige las 15 palabras o expresiones más útiles para un estudiante. Para cada una, da el significado en español, la frase del video y un ejemplo nuevo.",
        "Voici la transcription d'une vidéo en $1 que j'ai regardée. Choisis les 15 mots ou expressions les plus utiles pour un apprenant. Pour chacun, donne le sens en français, la phrase de la vidéo et un nouvel exemple."),
    "prompt_summary": ("Built-in prompt; $1 = the video's language inside a sentence",
        "Here is the transcript of a $1 video I watched. Summarize it in simple $1 in 5 short sentences, then ask me 3 questions to check that I understood.",
        "Esta es la transcripción de un video en $1 que vi. Resúmelo en un $1 sencillo en 5 frases cortas y luego hazme 3 preguntas para comprobar que lo entendí.",
        "Voici la transcription d'une vidéo en $1 que j'ai regardée. Résume-la en $1 simple en 5 phrases courtes, puis pose-moi 3 questions pour vérifier que j'ai compris."),
    "copyWithPrompt": ("Menu item", "Copy transcript with prompt", "Copiar transcripción con instrucción", "Copier la transcription avec consigne"),
    "actionCopyPrompt": ("Button", "Copy with prompt", "Copiar con instrucción", "Copier avec consigne"),
    "toastCopiedPrompt": ("$1 = word count", "Copied $1 words with your prompt", "Se copiaron $1 palabras con tu instrucción", "$1 mots copiés avec votre consigne"),
    "historyCopiedPrompt": ("Format column", "Copied with prompt", "Copiado con instrucción", "Copié avec consigne"),

    # --- new and rare words ---
    "lang_es": ("Language name", "Spanish", "Español", "Espagnol"),
    "lang_fr": ("Language name", "French", "Francés", "Français"),
    "wordsTitle": ("Popup heading; $1 = language name", "New and rare words ($1)", "Palabras nuevas y poco oídas ($1)", "Mots nouveaux et rares ($1)"),
    "wordsIntro": ("Popup explanation",
        "Marks words you haven't heard in any video you've watched (new) and words you've heard only a few times (rare). Needs a word history, built once from your watched videos. Only word counts are kept, in this browser.",
        "Marca las palabras que no has oído en ningún video visto (nuevas) y las que has oído pocas veces (poco oídas). Necesita un historial de palabras, creado una vez a partir de tus videos vistos. Solo se guardan recuentos de palabras, en este navegador.",
        "Signale les mots jamais entendus dans vos vidéos regardées (nouveaux) et ceux entendus peu de fois (rares). Nécessite un historique de mots, créé une fois à partir de vos vidéos regardées. Seuls des comptes de mots sont gardés, dans ce navigateur."),
    "wordsNotBuilt": ("Status",
        "Not built yet. It goes slowly to spare Dreaming's servers: about 20 minutes per 500 watched videos, while a Dreaming tab is open.",
        "Aún no creado. Va despacio para no cargar los servidores de Dreaming: unos 20 minutos por cada 500 videos vistos, con una pestaña de Dreaming abierta.",
        "Pas encore créé. Il avance lentement pour ménager les serveurs de Dreaming : environ 20 minutes pour 500 vidéos, avec un onglet Dreaming ouvert."),
    "wordsStarting": ("Status", "Starting…", "Empezando…", "Démarrage…"),
    "wordsNeedsTab": ("Status", "Waiting for a Dreaming tab. Open Dreaming to start.", "Esperando una pestaña de Dreaming. Abre Dreaming para empezar.", "En attente d'un onglet Dreaming. Ouvrez Dreaming pour démarrer."),
    "wordsRunning": ("Status; $1 = done, $2 = total, $3 = minutes left",
        "$1 of $2 watched videos counted · about $3 min left. Keep a Dreaming tab open.",
        "$1 de $2 videos vistos contados · quedan unos $3 min. Deja abierta una pestaña de Dreaming.",
        "$1 sur $2 vidéos regardées comptées · environ $3 min restantes. Gardez un onglet Dreaming ouvert."),
    "wordsNeedsLogin": ("Status", "Paused: log in to Dreaming, then press Resume.", "En pausa: inicia sesión en Dreaming y pulsa Reanudar.", "En pause : connectez-vous à Dreaming, puis cliquez sur Reprendre."),
    "wordsStuck": ("Status: no tab picked up the sync",
        "Your Dreaming tab hasn't started. It was probably open before the extension was updated. Reload it to start.",
        "Tu pestaña de Dreaming no ha empezado. Probablemente estaba abierta antes de actualizar la extensión. Recárgala para empezar.",
        "Votre onglet Dreaming n'a pas démarré. Il était sans doute ouvert avant la mise à jour de l'extension. Rechargez-le pour démarrer."),
    "wordsReloadTab": ("Button", "Reload Dreaming tab", "Recargar pestaña de Dreaming", "Recharger l'onglet Dreaming"),
    "wordsPaused": ("Status; $1 = done, $2 = total", "Paused at $1 of $2 videos.", "En pausa en $1 de $2 videos.", "En pause à $1 sur $2 vidéos."),
    "wordsWaiting": ("Status; $1 = a time like 3:40 PM",
        "Dreaming's server had a problem, so the sync is resting. It tries again at $1.",
        "El servidor de Dreaming tuvo un problema, así que la sincronización descansa. Lo intentará de nuevo a las $1.",
        "Le serveur de Dreaming a eu un problème, la synchronisation fait une pause. Nouvel essai à $1."),
    "wordsDone": ("Status; $1 = number of videos, $2 = date",
        "Built from $1 watched videos · updated $2. Newly watched videos are added automatically.",
        "Creado a partir de $1 videos vistos · actualizado el $2. Los videos que veas se añaden solos.",
        "Créé à partir de $1 vidéos regardées · mis à jour le $2. Les nouvelles vidéos regardées sont ajoutées automatiquement."),
    "wordsBuild": ("Button", "Build my word history", "Crear mi historial de palabras", "Créer mon historique de mots"),
    "wordsUpdate": ("Button", "Check for new videos now", "Buscar videos nuevos ahora", "Chercher de nouvelles vidéos"),
    "wordsPause": ("Button", "Pause", "Pausar", "Pause"),
    "wordsResume": ("Button", "Resume", "Reanudar", "Reprendre"),
    "wordsShow": ("Switch", "Show new and rare words on Dreaming and in transcripts", "Mostrar palabras nuevas y poco oídas en Dreaming y en las transcripciones", "Afficher les mots nouveaux et rares sur Dreaming et dans les transcriptions"),
    "wordsRareSetting": ("Label for the choices 2 / 3 / 5 / 10", "Rare means heard in fewer than this many videos", "Poco oída significa oída en menos de estos videos", "Rare signifie entendu dans moins de vidéos que"),
    "wordsDelete": ("Button", "Delete word history", "Borrar historial de palabras", "Supprimer l'historique de mots"),
    "wordsDeleteConfirm": ("Confirm dialog", "Delete the word history for this language? You can build it again later.", "¿Borrar el historial de palabras de este idioma? Puedes volver a crearlo más tarde.", "Supprimer l'historique de mots de cette langue ? Vous pourrez le recréer plus tard."),
    "menuNewCount": ("Watch menu summary; $1 = number", "$1 new", "$1 nuevas", "$1 nouveaux"),
    "menuRareCount": ("Watch menu summary; $1 = number", "$1 rare", "$1 poco oídas", "$1 rares"),
    "wordsNewTitle": ("Transcript heading; $1 = number", "New words ($1)", "Palabras nuevas ($1)", "Mots nouveaux ($1)"),
    "wordsRareTitle": ("Transcript heading; $1 = number", "Rare words ($1)", "Palabras poco oídas ($1)", "Mots rares ($1)"),
    "wordsHeardIn": ("$1 = number of videos", "heard in $1 videos", "oída en $1 videos", "entendu dans $1 vidéos"),
    "wordsHeardInOne": ("Exactly one video", "heard in $1 video", "oída en $1 video", "entendu dans $1 vidéo"),
    "wordsBasis": ("Under the word lists; $1 = videos, $2 = rare limit",
        "Compared with the $1 videos you've watched. New: never heard in them. Rare: heard in fewer than $2.",
        "Comparado con los $1 videos que has visto. Nuevas: nunca oídas en ellos. Poco oídas: oídas en menos de $2.",
        "Comparé aux $1 vidéos que vous avez regardées. Nouveaux : jamais entendus. Rares : entendus dans moins de $2."),
    "wordsNone": ("No new or rare words", "No new or rare words: you've heard every word of this video before.", "Ninguna palabra nueva ni poco oída: ya has oído todas las palabras de este video.", "Aucun mot nouveau ni rare : vous avez déjà entendu tous les mots de cette vidéo."),

    # --- vocab on the page ---
    "vocabButton": ("Browse button; $1 = a length like \"60 min\"", "Vocab for next $1", "Vocabulario de los próximos $1", "Vocabulaire des $1 suivantes"),
    "vocabMenuTitle": ("Menu heading; $1 = a length like \"60 min\"", "Words to know for your next $1", "Palabras para tus próximos $1", "Mots à connaître pour vos $1 suivantes"),
    "copyVocab": ("Menu item / button", "Copy vocab", "Copiar vocabulario", "Copier le vocabulaire"),
    "downloadVocabCsv": ("Menu item", "Download word list", "Descargar lista de palabras", "Télécharger la liste de mots"),
    "vocabCopyNew": ("Heading of the copied list and of the word chips", "New", "Nuevas", "Nouveaux"),
    "vocabCopyRare": ("Heading of the copied list and of the word chips", "Rare", "Poco oídas", "Rares"),
    "vocabPanelTitle": ("Panel under the video, card button label", "New and rare words", "Palabras nuevas y poco oídas", "Mots nouveaux et rares"),
    "vocabPanelHint": ("Under the word chips", "Click a word to jump to where it's said.", "Haz clic en una palabra para ir a donde se dice.", "Cliquez sur un mot pour aller à l'endroit où il est dit."),
    "vocabNeedsHistory": ("No word history yet",
        "Build your word history first: open the extension's popup and press “Build my word history”.",
        "Primero crea tu historial de palabras: abre la ventana de la extensión y pulsa “Crear mi historial de palabras”.",
        "Créez d'abord votre historique de mots : ouvrez la fenêtre de l'extension et cliquez sur « Créer mon historique de mots »."),
    "toastCopiedVocab": ("$1 = number of words", "Copied $1 vocab words", "Se copiaron $1 palabras de vocabulario", "$1 mots de vocabulaire copiés"),
    "errCopyVocab": ("Error", "Couldn't copy, so the word list was downloaded as a text file.", "No se pudo copiar; la lista de palabras se descargó como archivo de texto.", "Copie impossible : la liste de mots a été téléchargée en fichier texte."),
    "historyVocab": ("Format column", "Vocab copied", "Vocabulario copiado", "Vocabulaire copié"),
    "historyVocabCsv": ("Format column", "Word list (CSV)", "Lista de palabras (CSV)", "Liste de mots (CSV)"),

    # --- export history ---
    "historyTitle": ("Heading / link", "Export history", "Historial de exportaciones", "Historique des exports"),
    "historyCsv": ("Button", "Download CSV", "Descargar CSV", "Télécharger CSV"),
    "historyEmpty": ("No rows", "Nothing exported yet.", "Todavía no has exportado nada.", "Rien n'a encore été exporté."),
    "historyNote": ("Under the list", "Kept only in this browser. Lists what you exported, not the transcripts themselves.", "Se guarda solo en este navegador. Muestra lo que exportaste, no las transcripciones.", "Conservé uniquement dans ce navigateur. Liste vos exports, pas les transcriptions."),
    "historyClear": ("Button", "Clear history", "Borrar historial", "Effacer l'historique"),
    "historyClearConfirm": ("Confirm dialog", "Clear the export history?", "¿Borrar el historial de exportaciones?", "Effacer l'historique des exports ?"),
    "historyCopied": ("Format column", "Copied", "Copiado", "Copié"),
    "historyOpened": ("Format column", "Opened", "Abierto", "Ouvert"),
}


def main():
    root = Path(__file__).resolve().parent.parent / "_locales"
    for i, lang in enumerate(LANGS):
        messages = {}
        for key, (description, *texts) in STRINGS.items():
            assert len(texts) == len(LANGS), f"{key} needs {len(LANGS)} translations"
            assert "$" not in re.sub(r"\$[1-9]", "", texts[i]), f"stray $ in {key}/{lang}"
            messages[key] = {"message": texts[i], "description": description}
        out = root / lang / "messages.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(messages, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {out.relative_to(root.parent)} ({len(messages)} strings)")


if __name__ == "__main__":
    main()
