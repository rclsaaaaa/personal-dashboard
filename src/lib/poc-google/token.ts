import { getVercelOidcToken } from '@vercel/oidc'
import { IdentityPoolClient, gaxios } from 'google-auth-library'

export async function issueToken(provider: string, account: string, scope: 'both' | 'calendar' | 'sheets' = 'both') {
    const audience = '//iam.googleapis.com/' + provider
    const endpoint = 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
        account + ':generateAccessToken'
    try {
        const client = new IdentityPoolClient({
            audience,
            subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
            token_url: 'https://sts.googleapis.com/v1/token',
            subject_token_supplier: {
                getSubjectToken: () => getVercelOidcToken({ audience: 'https:' + audience }),
            },
            service_account_impersonation_url: endpoint,
            service_account_impersonation: { token_lifetime_seconds: 600 },
            scopes: [
                ...(scope !== 'sheets' ? ['https://www.googleapis.com/auth/calendar.events.readonly'] : []),
                ...(scope !== 'calendar' ? ['https://www.googleapis.com/auth/spreadsheets.readonly'] : []),
            ],
        })
        const { token } = await client.getAccessToken()
        if (token) return { kind: 'issued', token } as const
    } catch (error) {
        // STS失敗やAPI無効化を、対象サービスアカウントの借用拒否と混同しない。
        if (error instanceof gaxios.GaxiosError && error.response?.status === 403 &&
            String(error.config?.url) === endpoint) {
            const details = error.response.data?.error?.details
            if (Array.isArray(details) && details.some(d => d?.reason === 'IAM_PERMISSION_DENIED' &&
                d.metadata?.permission === 'iam.serviceAccounts.getAccessToken')) {
                return { kind: 'iam_denied' } as const
            }
        }
    }
    return { kind: 'exchange_failed' } as const
}
