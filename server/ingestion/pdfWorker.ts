import { parentPort, workerData } from 'node:worker_threads'
import { extractText, getDocumentProxy } from 'unpdf'

const { text } = await extractText(await getDocumentProxy(workerData as Uint8Array), { mergePages: true })
parentPort!.postMessage(text)
