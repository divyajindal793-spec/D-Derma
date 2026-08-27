# D-Derma

A digital dermatology triage assistant built with Django. Visitors capture a
photo with their camera (or upload one), describe their symptom by speaking
or typing, and D-Derma — powered by Google's Gemini vision + language model —
conducts a short intake interview (one question at a time, like a real
consultation) before giving a plain-language summary of possibilities,
self-care steps, and red flags that mean "see a doctor now."

**AI backend:** Gemini API, free tier, no credit card required.
Get a key at https://aistudio.google.com/apikey

**This is a triage/education tool, not a medical device.** It never gives a
definitive diagnosis or prescribes treatment, and every summary ends by
recommending an in-person licensed dermatologist.

## How it works

1. **Examine** — capture/upload a photo of the skin concern.
2. **Describe** — speak (browser speech-to-text) or type what's going on.
3. **Discuss** — Gemini asks focused follow-ups: duration, severity, itch/pain,
   spreading, other symptoms, what's been tried.
4. **Assess** — once enough is known, Gemini returns a structured summary card:
   what it could be, self-care, red flags, and a reminder to see a real doctor.

## Tech stack

- **Backend:** Django 5, SQLite (swap for Postgres in production)
- **AI:** Google Gemini API (vision + text), called server-side, free tier
- **Voice input:** browser's native Web Speech API (Chrome/Edge) — no server
  round-trip needed
- **Camera:** `getUserMedia` + `<canvas>` capture, or file upload fallback

## Setup

```bash
# 1. Create and activate a virtual environment
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate

# 2. Install dependencies
pip install -r requirements.txt

# 3. Get a free Gemini API key (no credit card needed)
#    -> https://aistudio.google.com/apikey -> Create API key -> copy it

# 4. Configure your API key
cp .env.example .env
# then edit .env and set GEMINI_API_KEY=AIza...

# 5. Run migrations
python manage.py migrate

# 6. (optional) create an admin user to browse consultations in /admin/
python manage.py createsuperuser

# 7. Run the dev server
python manage.py runserver
```

Then open **http://127.0.0.1:8000/** in Chrome (best Web Speech API support)
and click "Begin an exam." Camera/mic access requires `localhost` or HTTPS —
both are satisfied by the dev server on your own machine.

## Project layout

```
d-derma/
├── dderma/                  # Django project settings/urls
├── consultation/
│   ├── models.py            # Consultation + Message
│   ├── ai_client.py         # System prompt + Gemini API calls
│   ├── views.py             # Pages + the send-message JSON API
│   └── templates/consultation/
│       ├── home.html        # Landing page
│       └── consult.html     # Camera/mic/chat interface
├── static/
│   ├── css/style.css        # Design tokens + all styling
│   └── js/consult.js        # Camera, mic, chat, assessment rendering
└── requirements.txt
```

## Notes on the AI behavior

The full interview logic and safety rules live in `consultation/ai_client.py`
(`SYSTEM_PROMPT`). Gemini is instructed to:
- ask exactly one follow-up question per turn,
- never state a definitive diagnosis or name specific prescription drugs,
- flag urgent red-flag symptoms immediately if it spots them,
- and end with a structured `FINAL_ASSESSMENT:`-prefixed message once it has
  enough information, which the frontend detects and renders as the summary
  card instead of a chat bubble.

Tune the interview order, tone, or number of questions by editing that prompt.

## About the free tier

Gemini's free tier (via Google AI Studio) doesn't require a credit card and
covers a generous number of requests per day — plenty for building and
demoing this project. Two things worth knowing:
- Free-tier requests may be used by Google to improve their models (this
  differs from paid-tier usage). Don't send real patient photos through the
  free tier if that matters to you.
- If you ever hit a rate limit (HTTP 429), the app will surface the error
  message from Gemini directly in the chat — just wait a minute and retry.
- `GEMINI_MODEL` in `.env` defaults to `gemini-2.5-flash`. If you want higher
  daily limits at the cost of some quality, try `gemini-2.5-flash-lite`.

## Production checklist (not done here, since this is a working prototype)

- Set `DJANGO_DEBUG=False` and a real `DJANGO_SECRET_KEY`
- Switch `DATABASES` to Postgres and `MEDIA_ROOT`/storage to S3 or similar
- Serve static files via `collectstatic` + a CDN/whitenoise
- Add rate limiting around the `send_message` endpoint
- Add real user accounts if you want consultations tied to people, not sessions
- Review HIPAA/health-data handling requirements for your jurisdiction before
  handling real patient photos in production
- Consider Gemini's paid tier if you outgrow free-tier rate limits
