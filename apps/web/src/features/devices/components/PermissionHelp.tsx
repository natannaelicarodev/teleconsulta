/**
 * Inline disclosure (decision 8). <details>/<summary> is keyboard and
 * screen-reader accessible without any script.
 */
export function PermissionHelp() {
  return (
    <details className="rounded-lg border bg-background p-3">
      <summary className="cursor-pointer font-medium">
        Como liberar a câmera e o microfone
      </summary>
      <dl className="mt-3 flex flex-col gap-3">
        <div>
          <dt className="font-medium">Chrome e Edge</dt>
          <dd>
            Clique no ícone à esquerda do endereço, ative Câmera e Microfone e
            recarregue a página.
          </dd>
        </div>
        <div>
          <dt className="font-medium">Firefox</dt>
          <dd>
            Clique no ícone de câmera riscada na barra de endereço, remova o
            bloqueio e recarregue a página.
          </dd>
        </div>
        <div>
          <dt className="font-medium">Safari</dt>
          <dd>
            No Mac, abra Safari &gt; Ajustes &gt; Sites e permita Câmera e
            Microfone para este site. No iPhone, abra Ajustes &gt; Apps &gt;
            Safari &gt; Câmera e Microfone. Depois recarregue a página.
          </dd>
        </div>
      </dl>
    </details>
  );
}

export default PermissionHelp;
