//! Proof of possession for a FROST participant share (used to gate share repair).

use secp256k1::{Message, Secp256k1, SecretKey, XOnlyPublicKey, schnorr::Signature};

use crate::{Error, Participant, PublicPackage, Result, WalletShare};

fn participant_xonly(public: &PublicPackage, participant: Participant) -> Result<XOnlyPublicKey> {
    let verifying = public
        .inner()
        .verifying_shares()
        .get(&participant.id())
        .ok_or(Error::Key)?;
    let bytes = verifying.serialize();
    let xonly: [u8; 32] = match bytes.len() {
        32 => bytes.try_into().map_err(|_| Error::Key)?,
        33 if bytes[0] == 0x02 || bytes[0] == 0x03 => bytes[1..].try_into().map_err(|_| Error::Key)?,
        _ => return Err(Error::Key),
    };
    XOnlyPublicKey::from_byte_array(xonly).map_err(|_| Error::Key)
}

pub fn sign_share_possession(share: &WalletShare, digest: &[u8; 32]) -> Result<[u8; 64]> {
    if share.participant() == Participant::A {
        return Err(Error::Roster);
    }
    let sk_bytes = share.key.signing_share().serialize();
    let scalar: [u8; 32] = sk_bytes.as_slice().try_into().map_err(|_| Error::Transcript)?;
    let secp = Secp256k1::signing_only();
    let sk = SecretKey::from_slice(&scalar).map_err(|_| Error::Key)?;
    let kp = secp256k1::Keypair::from_secret_key(&secp, &sk);
    Ok(secp
        .sign_schnorr(&Message::from_digest(*digest), &kp)
        .serialize())
}

pub fn verify_share_possession(
    public: &PublicPackage,
    participant: Participant,
    digest: &[u8; 32],
    signature: &[u8; 64],
) -> Result<()> {
    if participant == Participant::A {
        return Err(Error::Roster);
    }
    let key = participant_xonly(public, participant)?;
    let sig = Signature::from_byte_array(*signature);
    Secp256k1::verification_only()
        .verify_schnorr(&sig, &Message::from_digest(*digest), &key)
        .map_err(|_| Error::Key)
}