/** A link the analyst entered. The site it opens isn't told where the click came from. */
export default function SourceLink({ name, url }: { name: string; url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" title={url} className="text-sky-300 underline decoration-sky-300/40 underline-offset-2 hover:text-sky-200">
      {name}
    </a>
  )
}
