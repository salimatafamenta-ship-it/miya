"use client";

// Filet de sécurité de l'espace : une erreur imprévue d'un écran (envoi coupé, réponse illisible…) affiche un message
// en français simple, avec de quoi repartir, au lieu de la page technique en anglais. La barre latérale reste.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";

export default function ErreurEspace({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  const router = useRouter();
  // « Réessayer » relit l'écran auprès du serveur (une erreur venue de lui ne reviendrait sinon pas en arrière), puis le réaffiche
  const reessayer = () => startTransition(() => { router.refresh(); reset(); });
  return (
    <div className="page stack">
      <header className="page-tete">
        <div>
          <h1>Cet écran s’est interrompu</h1>
          <p className="page-sous">Un problème inattendu a arrêté l’affichage. Ce qui était déjà enregistré dans Miya l’est toujours.</p>
        </div>
      </header>
      <p className="error" role="alert">
        Une saisie en cours a pu être perdue. Cliquez sur « Réessayer ». Si vous étiez en train de confier un dossier à Miya,
        regardez d’abord dans « Dossiers » s’il a été créé avant de recommencer.
      </p>
      <div className="row">
        <button type="button" className="btn primaire" onClick={reessayer}>Réessayer</button>
        <Link href="/espace/dossiers" className="btn secondaire">Voir les dossiers</Link>
        <Link href="/espace/support" className="btn secondaire">Écrire au support</Link>
      </div>
    </div>
  );
}
