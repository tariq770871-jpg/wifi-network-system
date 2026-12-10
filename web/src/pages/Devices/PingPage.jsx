import PingPanel from './PingPanel'

// FEATURE: صفحة النبض/Ping المنفردة — تبويب مخصص للنبض من الراوتر (Admin/Support)
export default function PingPage() {
  return (
    <div className="space-y-5 animate-fade-in">
      <PingPanel />
    </div>
  )
}
