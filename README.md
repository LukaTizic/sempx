<div align="center">

# sempX

**3D Sneaker Store | Custom Product Configurator**

Made by **semperor**

<img src="https://img.shields.io/badge/-Astro-BC52EE?style=for-the-badge&logo=astro&logoColor=white" />
<img src="https://img.shields.io/badge/-Three.js-000000?style=for-the-badge&logo=threedotjs&logoColor=white" />
<img src="https://img.shields.io/badge/-React_Three_Fiber-000000?style=for-the-badge&logoColor=white" />
<img src="https://img.shields.io/badge/-Wix_Headless-0C6EFC?style=for-the-badge&logo=wix&logoColor=white" />
<img src="https://img.shields.io/badge/-PostHog-F54E00?style=for-the-badge&logo=posthog&logoColor=white" />
<img src="https://img.shields.io/badge/-TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
<img src="https://img.shields.io/badge/-Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" />

</div>

## About

sempX is a sneaker store where every shoe is a live 3D model. You can spin it, recolor the upper, sole, laces and accent, and buy the exact pair you designed. Each custom pair gets a short design code (like `SEMPX-D6S0`) that follows it through the cart, the order and your account.

Pages are rendered by Astro and ship almost no JavaScript. Only the 3D customizer runs in the browser. Wix Headless runs the store backend, and PostHog handles analytics, session replays and A/B tests.

## Features

- **3D viewer:** rotate and inspect every sneaker in real time.
- **Part-by-part customizer:** recolor individual zones and see changes instantly.
- **Buy your design:** the custom colors carry into the cart and the order as a design code.
- **Catalog and categories:** browse by category, filter by sport, price and color.
- **Cart and checkout:** powered by Wix eCommerce.
- **Member accounts:** sign up, sign in, reset password, see orders and saved designs.
- **Analytics:** funnels, session replays and A/B tests with PostHog.
- **Optimized 3D models:** a script compresses models and textures so they load fast.

## Tech stack

Astro, React, Three.js, React Three Fiber and Drei, Wix Headless (Stores, eCommerce, Members), PostHog, TypeScript, Tailwind CSS.

## Getting started

**You need:** Git, Node.js 24.22.1 or newer, a Wix account and (optionally) a PostHog account.

```bash
git clone https://github.com/LukaTizic/sempx.git
cd sempx
npm install
```

**Connect Wix.** This creates your own Wix site and writes `wix.config.json` and the `WIX_CLIENT_*` variables:

```bash
npm create @wix/new@latest -- headless link
npm run env
```

`npm run env` pulls your Wix variables into `.env.local`. Don't edit the `WIX_CLIENT_*` lines by hand.

**Add PostHog (optional).** Add your project token and host to `.env.local`, and put the same token in `src/scripts/posthog-public.ts`:

```env
PUBLIC_POSTHOG_PROJECT_TOKEN=phc_your_token
PUBLIC_POSTHOG_HOST=https://us.i.posthog.com
```

**Run it:**

```bash
npm run dev
```

Then open [http://localhost:4321](http://localhost:4321).

## Credits

Based on the 3D sneaker store tutorial by [JavaScript Mastery](https://www.youtube.com/@javascriptmastery).
