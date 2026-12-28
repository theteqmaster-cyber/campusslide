# Campus Slide

Interactive 3D walkthrough of the **NUST Technovation Centre & Main Campus** (National University of Science and Technology, Bulawayo), built for smooth exploration on any phone, tablet, laptop, or WebXR-ready VR headset.

## Highlights

- **Instant Pre-Load Cover**: Displays the NUST crest, animated *Campus Slide* title, subtle *M.P.A.S* footer mark, and a fading 1080p daylight render of the Technovation Centre—downloading zero 3D assets until you click **Click to Experience**.
- **Smooth Loading & Reveal**: Real byte-weighted progress bar across all 10 modular campus zones, shader warm-up, and a gentle cinematic glide onto Pedestrian Boulevard.
- **Friendly Cross-Device Controls**:
  - **Desktop / Laptop**: Drag to look, `WASD` or arrow keys (or scroll wheel) to walk, plus one-click viewpoints and an automated Guided Tour.
  - **Phones & Tablets**: Touch-drag to look, translucent bottom-left virtual Walk pad, and swipeable location chips.
  - **VR Ready**: Native WebXR `Enter VR` support appears automatically on supported headsets (over Vercel HTTPS), with optional Phone VR Split View tucked cleanly inside the `⋯` menu.

## Local Preview

```bash
python3 -m http.server 8088
```

Then open `http://127.0.0.1:8088`.

## Deployment (Vercel)

Pure static site (no build step required). Push to GitHub and import into Vercel—`vercel.json` sets `.glb` MIME types and immutable caching headers automatically.

---

*M.P.A.S*
