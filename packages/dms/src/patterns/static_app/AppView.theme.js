// Every class the static app's host markup uses. A site theme overrides any of them under
// `static_app.appView`. The app inside the frame styles itself; nothing here reaches into it.
export const appViewTheme = {
  wrapper: 'w-full flex flex-col',
  frame: 'w-full border-0 block h-[calc(100vh-4rem)]',
  message: 'max-w-xl mx-auto p-6 text-sm text-gray-600',
}
