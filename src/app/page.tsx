import { SendMessageForm } from '@/components/SendMessageForm'
import { MessageHistory } from '@/components/MessageHistory'

export default function HomePage() {
  return (
    <main className="min-h-screen bg-gray-50">
      <div className="mx-auto max-w-2xl px-4 py-12">
        <div className="mb-8 text-center">
          <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-wablas-green">
            <svg viewBox="0 0 24 24" className="h-7 w-7 fill-white">
              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
              <path d="M11.999 0C5.372 0 0 5.373 0 12.001c0 2.117.554 4.103 1.523 5.824L0 24l6.335-1.508A11.944 11.944 0 0012 24c6.628 0 12-5.373 12-12S18.627 0 11.999 0zm.001 21.818a9.818 9.818 0 01-5.026-1.376l-.36-.214-3.761.896.929-3.652-.235-.374A9.821 9.821 0 012.182 12c0-5.42 4.399-9.818 9.818-9.818 5.42 0 9.818 4.398 9.818 9.818 0 5.421-4.398 9.818-9.818 9.818z" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-gray-900">Wablas Integration Module</h1>
          <p className="mt-1 text-sm text-gray-500">WhatsApp Business API powered by Wablas</p>
        </div>

        <div className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-gray-200 mb-8">
          <h2 className="mb-4 text-base font-semibold text-gray-900">Send Message</h2>
          <SendMessageForm />
        </div>

        <div className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-gray-200">
          <h2 className="mb-4 text-base font-semibold text-gray-900">Message History</h2>
          <MessageHistory />
        </div>
      </div>
    </main>
  )
}
