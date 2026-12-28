import { Keypair } from '@stellar/stellar-sdk';
import type { AnchorConfig } from '../config.ts';

/**
 * The anchor's stellar.toml (SEP-1). Lists only the endpoints Prova actually serves,
 * so clients that read it discover exactly what can be tested.
 */
export function renderStellarToml(config: AnchorConfig): string {
  const signingKey = Keypair.fromSecret(config.signingSecret).publicKey();
  const lines = [
    '# Prova mock anchor. Test networks only.',
    `NETWORK_PASSPHRASE="${config.networkPassphrase}"`,
    `SIGNING_KEY="${signingKey}"`,
    `WEB_AUTH_ENDPOINT="${config.publicUrl}/auth"`,
    `KYC_SERVER="${config.publicUrl}/sep12"`,
    `ANCHOR_QUOTE_SERVER="${config.publicUrl}/sep38"`,
    `DIRECT_PAYMENT_SERVER="${config.publicUrl}/sep31"`,
    `TRANSFER_SERVER="${config.publicUrl}/sep6"`,
    `TRANSFER_SERVER_SEP0024="${config.publicUrl}/sep24"`,
    '',
    '[DOCUMENTATION]',
    'ORG_NAME="Prova mock anchor"',
    `ORG_URL="${config.publicUrl}"`,
    'ORG_DESCRIPTION="A mock Stellar anchor for testing integrations. Never holds real funds."',
    '',
    '[[CURRENCIES]]',
    'code="USDC"',
    `issuer="${config.usdcIssuer}"`,
    'status="test"',
    'display_decimals=2',
    'desc="USDC on a Stellar test network, quoted against fiat by SEP-38"',
    '',
  ];
  return lines.join('\n');
}
