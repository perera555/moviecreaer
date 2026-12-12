import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, Skeleton } from "@/src/components/ui";
import { requireUser } from "@/src/server/auth/current";
import { characterPhotoChoices, listCharacters, MAX_CHARACTERS } from "@/src/server/studios/characters";
import { CharacterForm, type PhotoChoice } from "./character-form";
import { deleteCharacterAction } from "./actions";

export const metadata: Metadata = { title: "Characters" };

async function Characters() {
  const user = await requireUser();
  const [chars, choices] = await Promise.all([listCharacters(user.id), characterPhotoChoices(user.id)]);
  const photos: PhotoChoice[] = choices.map((p) => ({ id: p.id, name: p.originalName, kind: p.kind, person: p.subjectName }));

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <h2 className="mb-3 font-semibold">New character</h2>
        {chars.length >= MAX_CHARACTERS ? (
          <p className="text-sm text-muted">You have {MAX_CHARACTERS} characters, the most you can keep. Delete one to add another.</p>
        ) : (
          <CharacterForm photos={photos} />
        )}
      </Card>

      {chars.length === 0 ? (
        <p className="text-sm text-muted">No characters yet.</p>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {chars.map((c) => (
            <li key={c.id}>
              <Card>
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{c.name}</h3>
                    <p className="text-xs text-muted">
                      {c.assetIds.length} photo{c.assetIds.length === 1 ? "" : "s"}
                    </p>
                  </div>
                  <form action={deleteCharacterAction}>
                    <input type="hidden" name="id" value={c.id} />
                    <button type="submit" className="text-sm text-muted hover:text-danger" aria-label={`Delete ${c.name}`}>
                      Delete
                    </button>
                  </form>
                </div>
                <details>
                  <summary className="cursor-pointer text-sm text-brand">Edit</summary>
                  <div className="mt-3">
                    <CharacterForm photos={photos} initial={{ id: c.id, name: c.name, description: c.description, assetIds: c.assetIds }} />
                  </div>
                </details>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function CharactersPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-semibold tracking-tight">Characters</h1>
      <p className="mt-1 text-sm text-muted">
        Save the people, mascots or products you use again and again. Cast them in a project and the AI keeps them looking the same in every scene.
      </p>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Characters />
        </Suspense>
      </div>
    </div>
  );
}
