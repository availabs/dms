# @availabs/dms

A React library for content and data sites: pages edited in the browser, datasets, users and permissions, and
themes. It pairs with [`@availabs/dms-server`](https://www.npmjs.com/package/@availabs/dms-server), which
stores everything in SQLite or Postgres.

**Pre-release.** Versions under the `next` tag change without notice.

## Start a new app

```bash
npm create dms-app@next my-app
cd my-app
npm run dev
```

That gives a working app on SQLite with nothing else to set up. Open the address it prints and create your site.

## Use it in an existing Vite app

```bash
npm install @availabs/dms@next @availabs/dms-server@next
```

```js
// vite.config.js
import dms from '@availabs/dms/vite';
export default { plugins: [react(), tailwindcss(), dms()] };
```

```jsx
import { DmsSite, adminConfig } from '@availabs/dms';
```

The package ships its source (JSX, TypeScript, CSS), so it needs a bundler; the Vite preset above sets the
aliases it relies on. The starter app made by `create-dms-app` is the reference setup.

## Licence

MIT
