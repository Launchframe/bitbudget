//! Recreate share A from shares B and C, then refresh all three.
//!
//! Repair uses the FROST repairable-threshold scheme and returns the same
//! share A. Refresh is a distributed zero-secret DKG: the group public key
//! stays, and the previous share A no longer matches the new co-signer share.
//! `compute_refreshing_shares` is not used; that dealer would learn every share.

use std::collections::BTreeMap;

use frost_secp256k1_tr as frost;
use rand_core::OsRng;
use zeroize::Zeroizing;

use crate::{Error, Participant, PublicPackage, Result, WalletShare, peers, unique};

pub struct RepairHelper {
    participant: Participant,
    deltas: BTreeMap<frost::Identifier, frost::keys::repairable::Delta>,
}

impl RepairHelper {
    pub fn start(share: &WalletShare) -> Result<Self> {
        if share.participant() == Participant::A {
            return Err(Error::Roster);
        }
        let helpers = [Participant::B.id(), Participant::C.id()];
        let deltas = frost::keys::repairable::repair_share_part1::<frost::Secp256K1Sha256TR, _>(
            &helpers,
            share.key_package(),
            &mut OsRng,
            Participant::A.id(),
        )?;
        Ok(Self {
            participant: share.participant(),
            deltas,
        })
    }

    pub fn participant(&self) -> Participant {
        self.participant
    }

    pub fn delta_for(&self, peer: Participant) -> Result<Vec<u8>> {
        if peer == self.participant || peer == Participant::A {
            return Err(Error::Roster);
        }
        Ok(self.deltas.get(&peer.id()).ok_or(Error::Transcript)?.serialize())
    }

    pub fn export_state(&self) -> Result<Zeroizing<Vec<u8>>> {
        let mut bytes = Zeroizing::new(b"BitBudget-REPAIR\x01".to_vec());
        bytes.push(self.participant as u8);
        let count = self.deltas.len();
        if count == 0 || count > 3 || bytes.len() + 4 > 16_384 {
            return Err(Error::Transcript);
        }
        bytes.extend_from_slice(&(count as u32).to_le_bytes());
        for (id, delta) in &self.deltas {
            push(&mut bytes, &id.serialize())?;
            push(&mut bytes, &delta.serialize())?;
        }
        Ok(bytes)
    }

    pub fn restore_state(bytes: &[u8]) -> Result<Self> {
        let magic = b"BitBudget-REPAIR\x01";
        if bytes.len() > 16_384 || bytes.len() <= magic.len() + 1 + 4 || !bytes.starts_with(magic) {
            return Err(Error::Transcript);
        }
        let mut reader = Reader::rest(&bytes[magic.len()..]);
        let participant_byte = reader.take(1)?[0];
        let participant = Participant::try_from(participant_byte as u16)?;
        let count = u32::from_le_bytes(reader.take(4)?.try_into().map_err(|_| Error::Transcript)?) as usize;
        if count == 0 || count > 3 {
            return Err(Error::Transcript);
        }
        let mut deltas = BTreeMap::new();
        for _ in 0..count {
            let id_bytes = reader.part()?;
            let delta_bytes = reader.part()?;
            let id = frost::Identifier::deserialize(id_bytes)?;
            let delta = frost::keys::repairable::Delta::deserialize(delta_bytes)?;
            deltas.insert(id, delta);
        }
        reader.finish()?;
        if participant == Participant::A {
            return Err(Error::Roster);
        }
        Ok(Self { participant, deltas })
    }

    pub fn sigma(self, peer: Participant, peer_delta: &[u8]) -> Result<Vec<u8>> {
        if peer == self.participant || peer == Participant::A {
            return Err(Error::Roster);
        }
        if peer_delta.is_empty() || peer_delta.iter().all(|byte| *byte == 0) {
            return Err(Error::Transcript);
        }
        let own = self.deltas.get(&self.participant.id()).ok_or(Error::Transcript)?.serialize();
        let deltas = [
            frost::keys::repairable::Delta::deserialize(&own)?,
            frost::keys::repairable::Delta::deserialize(peer_delta)?,
        ];
        Ok(frost::keys::repairable::repair_share_part2(&deltas).serialize())
    }
}

pub fn repair_share_a(public: &PublicPackage, sigma_b: &[u8], sigma_c: &[u8]) -> Result<WalletShare> {
    let sigmas = [
        frost::keys::repairable::Sigma::deserialize(sigma_b)?,
        frost::keys::repairable::Sigma::deserialize(sigma_c)?,
    ];
    let key = frost::keys::repairable::repair_share_part3(&sigmas, Participant::A.id(), public.inner())?;
    let share = WalletShare::from_parts(Participant::A, key, public.clone())?;
    if share.public_package().output_key()? != public.output_key()? {
        return Err(Error::Key);
    }
    Ok(share)
}

pub struct RefreshRound1 {
    participant: Participant,
    secret: frost::keys::dkg::round1::SecretPackage,
    package: frost::keys::dkg::round1::Package,
    stored_a: Vec<u8>,
    stored_c: Vec<u8>,
}

pub struct RefreshRound2 {
    participant: Participant,
    secret: frost::keys::dkg::round2::SecretPackage,
    transcript: BTreeMap<frost::Identifier, frost::keys::dkg::round1::Package>,
}

pub type RefreshMessages = Vec<(Participant, Vec<u8>)>;

impl RefreshRound1 {
    pub fn start(participant: Participant) -> Result<Self> {
        let (secret, package) = frost::keys::refresh::refresh_dkg_part1(participant.id(), 3, 2, OsRng)?;
        Ok(Self {
            participant,
            secret,
            package,
            stored_a: Vec::new(),
            stored_c: Vec::new(),
        })
    }

    pub fn stored_package(&self, participant: Participant) -> Result<Vec<u8>> {
        match participant {
            Participant::A if !self.stored_a.is_empty() => Ok(self.stored_a.clone()),
            Participant::C if !self.stored_c.is_empty() => Ok(self.stored_c.clone()),
            _ => Err(Error::Transcript),
        }
    }

    pub fn package(&self) -> Result<Vec<u8>> {
        Ok(self.package.serialize()?)
    }

    pub fn export_state(self, from_a: &[u8], from_c: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
        if self.participant != Participant::B {
            return Err(Error::Roster);
        }
        let mut bytes = Zeroizing::new(b"BitBudget-REFRESH\x01".to_vec());
        let secret = Zeroizing::new(self.secret.serialize()?);
        push(&mut bytes, &secret)?;
        push(&mut bytes, &self.package.serialize()?)?;
        push(&mut bytes, from_a)?;
        push(&mut bytes, from_c)?;
        Ok(bytes)
    }

    pub fn restore_state(bytes: &[u8]) -> Result<Self> {
        let mut reader = Reader::open(bytes)?;
        let secret = frost::keys::dkg::round1::SecretPackage::deserialize(reader.part()?)?;
        let package = frost::keys::dkg::round1::Package::deserialize(reader.part()?)?;
        let from_a = reader.part()?.to_vec();
        let from_c = reader.part()?.to_vec();
        reader.finish()?;
        if secret.identifier() != &Participant::B.id()
            || *secret.min_signers() != 2
            || *secret.max_signers() != 3
            || secret.commitment() != package.commitment()
        {
            return Err(Error::Transcript);
        }
        Ok(Self {
            participant: Participant::B,
            secret,
            package,
            stored_a: from_a,
            stored_c: from_c,
        })
    }

    pub fn advance(self, packages: Vec<(Participant, Vec<u8>)>) -> Result<(RefreshRound2, RefreshMessages)> {
        let transcript = unique(
            packages
                .into_iter()
                .map(|(id, bytes)| Ok((id, frost::keys::dkg::round1::Package::deserialize(&bytes)?)))
                .collect::<Result<_>>()?,
        )?;
        peers(self.participant, &transcript)?;
        let (secret, outgoing) = frost::keys::refresh::refresh_dkg_part2(self.secret, &transcript)?;
        let mut messages = Vec::new();
        for recipient in [Participant::A, Participant::B, Participant::C] {
            if let Some(package) = outgoing.get(&recipient.id()) {
                messages.push((recipient, package.serialize()?));
            }
        }
        Ok((
            RefreshRound2 {
                participant: self.participant,
                secret,
                transcript,
            },
            messages,
        ))
    }
}

impl RefreshRound2 {
    pub fn participant(&self) -> Participant {
        self.participant
    }

    pub fn finish(self, received: RefreshMessages, current: WalletShare) -> Result<WalletShare> {
        if current.participant() != self.participant {
            return Err(Error::Roster);
        }
        let packages = unique(
            received
                .into_iter()
                .map(|(id, bytes)| Ok((id, frost::keys::dkg::round2::Package::deserialize(&bytes)?)))
                .collect::<Result<_>>()?,
        )?;
        peers(self.participant, &packages)?;
        let old_output = current.public_package().output_key()?;
        let (key, public) = frost::keys::refresh::refresh_dkg_shares(
            &self.secret,
            &self.transcript,
            &packages,
            current.public_package().inner().clone(),
            current.into_key_package(),
        )?;
        if public.verifying_key().serialize()?[1..] != old_output {
            return Err(Error::Key);
        }
        WalletShare::from_parts(self.participant, key, PublicPackage::from_inner(public)?)
    }
}

fn push(bytes: &mut Vec<u8>, part: &[u8]) -> Result<()> {
    if part.is_empty() || bytes.len() + 4 + part.len() > 16_384 {
        return Err(Error::Transcript);
    }
    bytes.extend_from_slice(&(part.len() as u32).to_le_bytes());
    bytes.extend_from_slice(part);
    Ok(())
}

struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    fn rest(bytes: &'a [u8]) -> Self {
        Self(bytes)
    }

    fn open(bytes: &'a [u8]) -> Result<Self> {
        let magic = b"BitBudget-REFRESH\x01";
        if bytes.len() > 16_384 || !bytes.starts_with(magic) {
            return Err(Error::Transcript);
        }
        Ok(Self::rest(&bytes[magic.len()..]))
    }

    fn take(&mut self, length: usize) -> Result<&'a [u8]> {
        if self.0.len() < length {
            return Err(Error::Transcript);
        }
        let (part, rest) = self.0.split_at(length);
        self.0 = rest;
        Ok(part)
    }

    fn part(&mut self) -> Result<&'a [u8]> {
        let length = u32::from_le_bytes(self.take(4)?.try_into().map_err(|_| Error::Transcript)?) as usize;
        if length == 0 || length > 16_384 {
            return Err(Error::Transcript);
        }
        self.take(length)
    }

    fn finish(self) -> Result<()> {
        if self.0.is_empty() { Ok(()) } else { Err(Error::Transcript) }
    }
}
