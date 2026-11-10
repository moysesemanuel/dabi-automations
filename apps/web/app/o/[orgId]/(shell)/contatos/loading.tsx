export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Carregando contatos…</span>
      <div className="skel skel-bar" />
      <div className="skel skel-table" />
    </div>
  );
}
