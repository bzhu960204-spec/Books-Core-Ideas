import { Capacitor } from '@capacitor/core'

export default function App() {
  return (
    <main className="app">
      <h1>Books Reader</h1>
      <p>书库还是空的。导入功能会在下一步加入。</p>
      <p className="meta">运行平台：{Capacitor.getPlatform()}</p>
    </main>
  )
}
