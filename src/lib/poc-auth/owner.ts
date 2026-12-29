type Identity = { iss?: unknown; sub?: unknown }
type Owner = { issuer: string; subject: string }

export async function readForOwner<T>(
    owner: Owner | null,
    getIdentity: () => Promise<Identity | null>,
    read: () => Promise<T>,
) {
    if (!owner?.issuer.trim() || !owner.subject.trim()) return { status: 503 } as const
    const identity = await getIdentity()
    if (!identity) return { status: 401 } as const
    if (identity.iss !== owner.issuer || identity.sub !== owner.subject) {
        return { status: 403 } as const
    }
    return { status: 200, data: await read() } as const
}
