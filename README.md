<img src="assets/PolyTuneLogo.png" width="100" />

# PolyTune

**Learn any language through the music you already play.**

PolyTune is a native Android **AI musical language learning app** built with React Native and Expo (SDK 56). Instead of switching between flashcard drills and separate lyric websites, PolyTune connects directly to whatever song is playing in **Spotify, YouTube Music, or any Android media player**, streams **real-time synced, romanized, and translated lyrics**, and turns every track into an interactive AI language tutor—complete with line-by-line grammar breakdowns, IPA phonetics, progressive study modes, song quizzes, spaced-repetition flashcards, and AI pronunciation coaching.

![PolyTune Showcase](assets/img2.jpeg)

![PolyTune Showcase](assets/img1.jpeg)

---

## How PolyTune Works

1. **Play any song anywhere** — Keep using Spotify, YouTube Music, or your favorite Android player. PolyTune's custom Kotlin native module listens to system media sessions with minimal battery overhead.
2. **Follow along in three layers** — View **Original script**, **Romanization** (for reading aloud), and **Translation** (in any of 10 supported target languages) synced line-by-line to playback.
3. **Train your ear while listening** — Tap any line to **seek** straight to that lyric, set **A/B Chorus Loops** on tricky sections, or toggle **Blur**, **Smart Cloze**, and **Immersion** study modes.
4. **Understand, speak, and retain** — Tap any line for an **AI Lyric Deep Dive**, take the track's **AI Song Lesson & Quiz**, practice speaking with the **AI Pronunciation Coach**, and review saved words with **FSRS spaced-repetition flashcards**.

---

## Full Feature Suite

### 1. Real-Time Synced Lyrics & Multi-Language Translation
* **Universal Media Sync:** Works across Spotify, YouTube Music, and any Android app broadcasting a media session, with real-time playback position tracking and remote play/pause/seek control.
* **10 Target Explanation & Translation Languages:** `English (EN)`, `Spanish (ES)`, `French (FR)`, `Korean (KO)`, `Japanese (JA)`, `Chinese Simplified (ZH)`, `Portuguese (PT)`, `German (DE)`, `Arabic (AR)`, and `Hindi (HI)`.
* **Zero-Latency + AI Romanization:** Instant local transliteration and AI-assisted romanization across Japanese (romaji), Korean (Hangul), Chinese (Pinyin), Cyrillic (Russian/Ukrainian), Indic/Devanagari, Tamil, Thai, Arabic/Hebrew, and Latin scripts.
* **Customizable Lyrics Layout:** Configure which lyric layers appear and in what order (`Original`, `Romanised`, `Translation`), plus typography/layout preferences.
* **Offline Downloads:** Save synced or unsynced tracks offline so they stream with zero network dependency.
* **Community Lyrics Upload:** Missing lyrics for a niche track? Paste `Original`, `Romanised`, or `English` lyrics in a 3-pill uploader; AI fills the missing layers, and PolyTune automatically checks providers every 7 days to upgrade tracks when synced lyrics become available.

### 2. Active Listening & Progressive Study Modes
* **Tap-to-Seek:** Tap any synced lyric line to jump playback directly to that timestamp in your music player.
* **Chorus A/B Looping *(Encore)*:** Anchor a start line and end line to loop a verse or chorus endlessly while shadowing vocals or dissecting fast bars.
* **4 Progressive Study Modes:**
  * **Learn (Default):** Displays your configured Original, Romanisation, and Translation layers.
  * **Blur Translation:** Hides translations until tapped so you test comprehension first.
  * **Smart Cloze (Listen & Catch) *(Encore)*:** Masks 1–2 key words per line so you actively listen to catch them—tap to reveal.
  * **Immersion Mode *(Encore)*:** Shows native script only; tap any line to peek without changing Settings.

### 3. AI Lyric Deep Dive (Tap Any Line)
* **Natural & Literal Meaning:** Explains both what the line means naturally in your target language and its word-for-word literal structure.
* **Grammar, Slang & Cultural Nuance:** Concise notes explaining particles, poetic contractions, idioms, and register.
* **Say-It-Aloud Phonetics & IPA:** Syllable-by-syllable hyphenated phonetic guide (with stressed syllables capitalized) paired with full IPA transcription.
* **Interactive Word-by-Word Breakdown:** Clickable tokens showing surface form, dictionary lemma, romanized reading, phonetics, IPA, part of speech, and meaning—with **1-tap Save to Flashcards** or **"I know this"** tracking.
* **Everyday Example Sentences:** 2 practical real-world sentences reusing the line's key vocabulary or grammar pattern, plus normal/slow audio pronunciation playback.

### 4. AI Song Lessons, Quizzes & Song Mastery
* **Structured Song Lesson:** Automatically analyzes a track for **Difficulty** (`Beginner`, `Intermediate`, `Advanced`), **CEFR / JLPT / TOPIK / HSK level**, a vibe/register summary, 5–8 high-value **Key Words**, and 2 core **Grammar Patterns**.
* **5-Question Quiz:** Mixes **Cloze** (fill-in-the-missing-lyric) and **Meaning** questions with explanations, automatically tracking best quiz scores and Song Mastery.
* **Free Revisit Guarantee:** Once you unlock a song's lesson, revisiting that song stays free even on the Free plan.

### 5. Vocabulary Bank & FSRS Spaced-Repetition Flashcards (`Learn` Tab)
* **FSRS Scheduling:** Modern Free Spaced Repetition Scheduler (`Again` / `Hard` / `Good` / `Easy`) calculates optimal review intervals, stability, and difficulty per word.
* **Audio & Phonetics Built-In:** Play normal or slow pronunciation directly inside flashcard reviews alongside reading, phonetics, IPA, and original song context.
* **Known Words Tracking:** Mark familiar words as `"I know this"` so they are tracked for mastery without counting against the Free flashcard cap.
* **Streaks & Study Reminders:** Tracks daily study streaks, total reviews, and configurable local study reminder notifications.

### 6. AI Pronunciation Coach
* **Speak & Get Scored (up to 12s clips):** Record yourself saying a lyric line or flashcard word right inside the app.
* **Multimodal AI Feedback:** Scores accuracy from **0–100**, flags whether speech was intelligible, grades every word/chunk as **`good`**, **`close`**, or **`missed`**, and gives concise mouth-shape, stress, pitch, and rhythm tips.

### 7. Shareable Learning Recaps & Dynamic Visual Polish
* **Shareable Learning Recap Cards:** Export clean, branded monthly or all-time progress cards (songs studied, words saved/mastered, streak, quiz accuracy) with selectable visual themes *(including Encore themes)*.
* **Album-Art Dynamic Theming:** Automatically extracts dominant colors from the current song's cover art, or lets users pick curated theme presets, custom hex swatches, or **Disco Mode**.

---

## Free vs. PolyTune Encore

| Capability | Free Plan | PolyTune Encore |
| :--- | :--- | :--- |
| **New-Track Synced Translations** | 3 new tracks / day *(cached tracks always free)* | **Unlimited** |
| **AI Lyric Deep Dives** | 3 unique lines / day *(re-opening unlocked lines free)* | **Unlimited** |
| **AI Song Lessons & Quizzes** | 1 new song / day *(studied songs free to revisit)* | **Unlimited** |
| **Vocabulary Flashcard Bank** | 25 saved words *(unlimited "Known Words")* | **Unlimited** |
| **AI Pronunciation Checks** | 2 checks / day | **30 checks / day** |
| **Study Modes** | Learn, Blur Translation | + **Smart Cloze** & **Immersion Mode** |
| **Playback & Sharing** | Tap-to-Seek, Signature Recap | + **Chorus A/B Loop** & **Encore Recap Themes** |

---

## Landing Page Designer Handover Brief

Use everything in this section as the creative and product specification for designing the PolyTune marketing landing page.

### Positioning & Target Audience
* **One-Liner:** *"Turn every song you love into a language lesson."*
* **Audience:** Music-first language learners—K-Pop fans, anime/J-Pop listeners, Latin/Afrobeats/global pop fans, and commuters who already listen to music daily in Spotify or YouTube Music and want effortless comprehension without boring textbook drills.
* **Core Differentiator:** PolyTune does **not** ask users to switch music apps or upload audio files. It sits quietly beside Spotify/YouTube Music, syncs live lyrics automatically, and layers AI tutoring (phonetics, grammar, quizzes, FSRS flashcards, pronunciation scoring) directly on top of the music they already listen to.

### Brand Identity & Design System Tokens (Match the App)
* **Visual Tone:** Sleek dark-mode music player meets focused modern study studio—high contrast, crisp cards, ambient album-art glow, zero clutter.
* **Color Palette:**
  * Primary Background: `#121212` (Splash/Pure Black: `#000000`)
  * Surface: `#1E1E1E`
  * Card: `#252525`
  * Input / Pill Container: `#2A2A2A`
  * Border: `#3F3F46`
  * Primary Brand Accent: `#22C55E` (Dark: `#16A34A`, Glow: `0 0 24px rgba(34, 197, 94, 0.35)`)
  * Secondary Dynamic Accent Swatches (used for album-art / theme accents): `#38BDF8` (Sky), `#A78BFA` (Violet), `#FB7185` (Rose), `#F59E0B` (Amber), `#14B8A6` (Teal)
  * Text Hierarchy: Primary `#FFFFFF`, Muted `#A1A1AA`, Dim `#71717A`
* **Typography:** **Outfit** (`400 Regular`, `500 Medium`, `600 SemiBold`, `700 Bold`).
* **UI Geometry:** Large rounded cards (`20px` radius), pill buttons/badges (`9999px` radius), subtle `1px` borders (`#3F3F46`), and soft accent-tinted glows behind active player cards.
* **Existing Brand & Screenshot Assets in Repo:**
  * Logo: `assets/PolyTuneLogo.png` & `assets/PolyTuneLogo2.png`
  * App Screenshots: `assets/img1.jpeg`, `assets/img2.jpeg`

### Recommended Landing Page Section Structure
1. **Hero (Above the Fold):**
   * Eyebrow pill: `Android Beta • Works with Spotify & YouTube Music`
   * Headline + 2-line subheadline + Primary CTA (**Download Android Beta APK**) + Secondary CTA (**See How It Works**).
   * Right/center visual: Phone mockup showing the Now Playing synced lyrics card with Original / Romanized / Translation lines, glowing active line, and album-art accent tint.
2. **Music App Compatibility & Language Strip:**
   * Badges for Spotify, YouTube Music, and any Android media player + flag/script pills for the 10 target languages (`EN`, `ES`, `FR`, `KO`, `JA`, `ZH`, `PT`, `DE`, `AR`, `HI`) and multi-script romanization.
3. **"How It Works" (3-Step Horizontal Flow):**
   * Step 1: *Hit Play* (Spotify / YouTube Music) → Step 2: *Read & Loop Live* (Synced 3-layer lyrics + Chorus A/B loop) → Step 3: *Master the Song* (Deep Dive, Quiz, Flashcards, Speaking Coach).
4. **Interactive Feature Showcase (Alternating Cards / Bento Grid):**
   * **Synced Lyrics + Study Modes:** Highlight Blur, Smart Cloze, and Immersion modes.
   * **AI Lyric Deep Dive:** Show a tapped lyric line expanding into literal meaning, grammar/slang note, IPA + `sah-RAHNG-heh` phonetics, and word tokens.
   * **AI Song Lesson & Quiz:** Show CEFR/difficulty badge, key words, and a Cloze quiz card.
   * **AI Pronunciation Coach:** Show waveform/mic capture with `0–100` score and `good` / `close` / `missed` word chips.
   * **FSRS Flashcards & Shareable Recaps:** Show spaced-repetition review card + shareable monthly recap card.
5. **Privacy & Android Permission Reassurance Block:**
   * Explicitly explain *why* Android Notification Access is requested (solely to read currently playing track metadata so lyrics sync automatically—never reading messages or personal notifications) and *why* Microphone access is optional (only when tapping to practice pronunciation).
6. **Free vs. PolyTune Encore Comparison Section:**
   * Clean 2-column pricing/tier table highlighting generous Free daily usage + unlimited Encore unlocks (cached tracks and unlocked song lessons stay free to revisit).
7. **Beta Download & Quick Install Steps:**
   * Direct link to GitHub Releases APK + 3–4 visual mini-steps for Android sideloading (`Download APK → Allow from this source → Install & Play`).
8. **Footer:**
   * PolyTune logo, GitHub Releases link, Privacy Policy, Terms & Conditions, and Feedback/Bug Reporting note.

### Ready-to-Use Hero Copy Options
* **Option A (Emotional / Habit):** *"Learn any language from the songs stuck in your head."* — *"PolyTune syncs live, romanized, and translated lyrics with Spotify and YouTube Music—then turns every track into an AI deep dive, quiz, flashcard deck, and pronunciation coach."*
* **Option B (Direct / Functional):** *"Real-time AI lyrics & language tutoring for every track you play."* — *"Tap any line for grammar breakdowns, phonetics, and IPA. Loop choruses, test your ear with Smart Cloze, and score your pronunciation in seconds."*
* **Primary CTA:** `Download Android Beta (APK)` · **Secondary CTA:** `Explore Features`

---

## 📥 Download the Beta (Android Only)

PolyTune is currently in open beta. Since it is not on the Play Store yet, you can download the raw APK directly.

### Installation Instructions:
1. Go to the [Releases page](https://github.com/Fash-Mayor/PolyTune/releases) and download the `latest` file.
2. Open the downloaded file on your Android device.
3. Your phone may show a warning: **"For your security, your phone is not allowed to install unknown apps from this source."**
4. Tap **Settings** on that prompt, and toggle on **"Allow from this source"**.
5. Tap **Install** and open the app!

*Note: PolyTune requires notification access to read your current media playback. It does not collect or store your personal notification data. Microphone access is only requested if you choose to use AI Pronunciation Practice. More details are available in-app.*

---

## 🐛 Feedback & Bug Reports
You can report issues directly inside the app: use **Sync Issue** on any playing track to report a sync or translation issue, and use the **Feedback** tab to submit general bug reports.

## 🛠️ Built With
* **Mobile App:** React Native, Expo SDK 56, Expo Router, TypeScript, NativeWind (Tailwind CSS)
* **Native Android Media Engine:** Custom Kotlin module (`expo-ambient-listener`) for low-battery media-session interception and playback/seek controls
* **Backend & Database:** Supabase (PostgreSQL, Row-Level Security, Edge Functions)
* **AI Engine:** Google Gemini (translation, romanization fallback, structured Lyric Deep Dives, Song Lessons, and multimodal audio Pronunciation Scoring)
* **Subscriptions & Analytics:** RevenueCat & PostHog
