This is a [Next.js](https://nextjs.org) project (anonymous chat rooms) backed by
Firebase Authentication, Cloud Firestore, Cloud Storage, and Cloud Functions.

## Getting Started

### Local development with the Firebase Emulator Suite (recommended)

This runs the whole stack locally with no real Firebase project or credentials.
Requirements: Node.js 22, Java (for the Firestore/Auth/Storage emulators), and the
Firebase CLI (`npm install -g firebase-tools`).

```bash
# 1. Install dependencies and build the Cloud Functions
npm ci
npm --prefix functions ci
npm --prefix functions run build

# 2. Start the emulators (Auth, Functions, Firestore, Storage, UI on :4000)
npm run emulators
# (equivalently: firebase emulators:start --project demo-anonymous \
#   --only auth,functions,firestore,storage)

# 3. In another terminal, start the dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the app and
[http://localhost:4000](http://localhost:4000) for the Emulator UI.

The client is pointed at the emulators by `.env.development`
(`NEXT_PUBLIC_FIREBASE_EMULATORS=true`), which Next.js loads only for `next dev`.
Admin sign-in uses the Auth emulator's Google popup — sign in with the admin email
configured in `src/lib/auth-constants.ts` and make sure "Email verified" is set.

### Developing against a real Firebase project

Create a git-ignored `.env.local` with your real `NEXT_PUBLIC_FIREBASE_*` values
and set `NEXT_PUBLIC_FIREBASE_EMULATORS=false`; it overrides `.env.development`.
Then run `npm run dev`.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
