import { Check, Copy, ExternalLink, X } from 'lucide-react'
import { useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
function MessageBubble({ role, content = "", images = [], sources = [] }) {
  const isUser = role === "user"
  const [lightBox, setLightBox] = useState(null)
  const [copiedCode, setCopiedCode] = useState("")
  const [copiedMessage, setCopiedMessage] = useState(false)
  const [expandedSource,setExpandedSource]=useState(null)

  const copyCode = async (code) => {
    await navigator.clipboard.writeText(code)
    setCopiedCode(code)
    setTimeout(() => {
      setCopiedCode("")
    }, 2000)
  }

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(content)
      setCopiedMessage(true)
      setTimeout(() => setCopiedMessage(false), 1800)
    } catch (error) {
      console.error("Could not copy message",error)
    }
  }

  return (
    <div className={`group flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div className={`relative w-fit max-w-[92vw] md:max-w-[78%]
  px-4 py-3 rounded-2xl
  break-words overflow-hidden
  leading-relaxed
        ${isUser
          ? "border border-violet-300/15 bg-[#39274a] text-slate-100 rounded-tr-sm"
          : "bg-transparent text-slate-200 rounded-tl-sm"
        }`}>


        {images.length > 0 && (
          <div className='flex flex-wrap gap-3 mt-4'>
            {images.map((img, i) => (
              <img
                key={i}
                src={img}
                onClick={() => setLightBox(img)}
                loading="lazy"
                onError={(e) => e.currentTarget.remove()}
                alt="Attached image"
                className="w-40 h-28 rounded-xl object-cover border border-white/10 cursor-zoom-in hover:opacity-90 transition"

              />
            ))}
          </div>
        )}


        <Markdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: ({ children }) => (
              <h1 className='text-2xl font-bold mt-5 mb-3'>{children}</h1>
            ),
            h2: ({ children }) => (
              <h2 className='text-xl font-semibold mt-4 mb-2'>{children}</h2>
            ),
            h3: ({ children }) => (
              <h3 className='text-lg font-semibold mt-3 mb-2'>{children}</h3>
            ),
            p: ({ children }) => (
              <p className='mb-3 whitespace-pre-wrap break-words'>{children}</p>
            ),
            ul: ({ children }) => (
              <ul className='list-disc pl-5 space-y-1 my-2'>{children}</ul>
            ),
            ol: ({ children }) => (
              <ol className='list-decimal pl-5 space-y-1 my-2'>{children}</ol>
            ),
            table: ({ children }) => (
              <div className='overflow-x-auto my-4'>
                <table className='min-w-full border border-white/10'>
                  {children}
                </table>
              </div>
            ),
            th: ({ children }) => (

              <th className='border border-white/10 bg-white/5 px-3 py-2 text-left'>
                {children}
              </th>

            ),
            td: ({ children }) => (

              <td className='border border-white/10 px-3 py-2'>
                {children}
              </td>

            ),

            a: ({ href, children }) => (

              <a href={href}
                target="_blank"
                rel="noreferrer"
                className="text-indigo-400 underline inline-flex items-center gap-1"
              >
                {children}
                <ExternalLink size={14} />
              </a>

            ),
            code: ({ className, children }) => {
              const value = String(children).trim()
              

              if (!className) {
                return (
                  <code className='px-1.5 py-0.5 rounded bg-white/10 text-indigo-200'>
                    {value}
                  </code>
                )

              }

              const language = className.replace("language-", "")

              return (
                <div className='my-4 overflow-hidden rounded-xl border border-white/10 bg-[#111318]'>
                  <div className='flex items-center justify-between bg-[#1b1d24] border-b border-white/10 px-4 py-2'>
                    <span className='uppercase text-xs text-slate-400'>
                      {language}
                    </span>
                    <button className='flex items-center gap-1 text-xs' 
                    onClick={() => copyCode(value)}>
                      {
                        copiedCode == value ?
                          <>
                            <Check size={14}/>
                            Copied
                          </> :
                          <><Copy size={14} />Copy</>
                      }
                    </button>
                  </div>


                  <SyntaxHighlighter
                    language={language}
                    style={oneDark}
                    wrapLongLines
                    showLineNumbers
                    customStyle={{
                      margin: 0,
                      padding: "16px",
                      background: "#0d1117",
                      fontSize: "13px",
                    }}

                  >
                    {value}
                  </SyntaxHighlighter>


                </div>
              )
            },
          img:({src})=>{
            if(!src)return null;
            return (
              <img
                src={src}
                alt="Generated image"
                onClick={() => setLightBox(src)}
                loading="lazy"
                onError={(e) => e.currentTarget.remove()}
                className="w-40 h-28 rounded-xl object-cover border border-white/10 cursor-zoom-in hover:opacity-90 transition"
              />
            )
          }





          }}
        >
          {content}
        </Markdown>
        {!isUser && sources.length>0 && (
          <div className="mt-3 border-t border-white/[0.08] pt-2">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Sources</p>
            <div className="flex flex-wrap gap-1.5">
              {sources.map((source,index)=>(
                <button
                  key={`${source.documentId}-${source.citationId || index}`}
                  type="button"
                  aria-expanded={expandedSource===index}
                  onClick={()=>setExpandedSource(expandedSource===index ? null : index)}
                  className="rounded-md border border-violet-300/15 bg-violet-300/[0.06] px-2 py-1 text-left text-[10px] text-violet-200 hover:bg-violet-300/[0.12]"
                >
                  [{source.citationId || index+1}] {source.filename} · Page{source.pageNumbers?.length===1 ? "" : "s"} {source.pageNumbers?.join(", ")}
                </button>
              ))}
            </div>
            {sources.map((source,index)=>expandedSource===index && (
              <blockquote key={`${source.documentId}-passage`} className="mt-2 rounded-lg border-l-2 border-violet-400/50 bg-white/[0.035] px-3 py-2 text-xs text-slate-400">
                <p className="mb-1 text-[10px] text-slate-500">{source.filename} · Page{source.pageNumbers?.length===1 ? "" : "s"} {source.pageNumbers?.join(", ")}</p>
                {source.passage}
              </blockquote>
            ))}
          </div>
        )}
        {!isUser && content && (
          <button
            onClick={copyMessage}
            aria-label="Copy response"
            className='mt-1 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-slate-500 opacity-100 transition hover:bg-white/[0.06] hover:text-slate-200 sm:opacity-0 sm:group-hover:opacity-100'
          >
            {copiedMessage ? <Check size={13} /> : <Copy size={13} />}
            {copiedMessage ? "Copied" : "Copy"}
          </button>
        )}

      </div>
      {lightBox &&
        <div className='fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6'>
          <button
            className='absolute top-5 right-5 text-white/80 hover:text-white bg-white/10 rounded-full p-2'
            onClick={() => setLightBox(null)}
          >
            <X />
          </button>
          <img
            src={lightBox}
            alt="Image preview"
            className="max-w-[90vw] max-h-[85vh] rounded-2xl border border-white/10 shadow-2xl object-contain"

          />

        </div>}
    </div>
  )
}

export default MessageBubble
