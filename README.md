# ApresTable

**Log what you eat. Track how you feel. Analyze your patterns with any LLM.**

**ApresTable** is a lightweight, privacy-first **Progressive Web App (PWA)** designed to capture the link between your meals and your physical well-being — without the clutter of calorie counting, macro spreadsheets, or clinical medical interfaces.

After each meal, simply log:
1. **How you felt** since your last meal (energy, digestion, comfort, mood).
2. **What you just ate** (fast free-text or tag-based entry).

ApresTable keeps data capture dead simple today, while producing **clean, structured, LLM-ready exports** so you can later feed your history into local or cloud Large Language Models to uncover subtle patterns, correlations, and hypotheses over time.

---

## Key Features

- **Feedback-Loop First:** Built around a simple cycle (*last meal → current state → new meal*) rather than obsessive calorie tracking.
- **LLM-Ready Exports:** Export your chronological log in structured formats (`JSON`, `CSV`, or clean `Markdown`) specifically formatted to be pasted or ingested into LLMs for pattern discovery, summaries, and delayed correlation checks (0–72h windows).
- **Installable PWA:** Works seamlessly on iOS, Android, and desktop. Add it to your home screen for an app-like experience with offline support.
- **Local-First & Private:** Your health and eating habits belong to you. Data is stored locally on your device with no mandatory account, ads, or third-party tracking.
- **Fast Logging:** Designed to take less than 15 seconds per meal.
- **Model-Agnostic Analysis:** Keep full control over your privacy — analyze your exported journal with a local LLM (Ollama, LM Studio, llama.cpp) or your preferred AI assistant whenever you want.

---

## Why ApresTable?

Most existing food and symptom trackers are either:
- **Calorie-focused apps** that ignore how food actually makes you feel.
- **Proprietary medical apps** locked behind subscriptions, designed for chronic conditions, with heavy interfaces and closed data silos.

ApresTable separates **capture** from **analysis**: a frictionless, open-source journal built for fast daily logging, leaving deep reasoning and hypothesis generation to flexible LLM workflows.

---

## Getting Started

### Option 1: Use as a PWA (Recommended)
1. Open the deployed web app in your mobile browser (Safari on iOS / Chrome on Android).
2. Tap **Share → Add to Home Screen** (iOS) or **Install App** (Android).
3. Launch **ApresTable** offline or online directly from your home screen.

### Option 2: Run Locally
```bash
git clone [https://github.com/](https://github.com/)<your-username>/aprestable.git
cd aprestable
npm install
npm start