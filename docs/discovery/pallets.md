# FLOP runtime pallet inventory

Audited 2026-12-08T20:00:03.350Z against `https://testnet.flop.network` — specVersion 16859209, metadata V14.
Names are as reported by the chain; no pallet/event names are invented here.

## System (index 0)
**Storage**: Account, ExtrinsicCount, InherentsApplied, BlockWeight, BlockSize, BlockHash, ExtrinsicData, Number, ParentHash, Digest, Events, EventCount, EventTopics, LastRuntimeUpgrade, BlocksTillUpgrade, UpgradedToU32RefCount, UpgradedToTripleRefCount, ExecutionPhase, AuthorizedUpgrade, ExtrinsicWeightReclaimed
**Constants**: BlockWeights, BlockLength, BlockHashCount, DbWeight, Version, SS58Prefix

## Scheduler (index 1)
**Storage**: IncompleteSince, Agenda, Retries, Lookup
**Constants**: MaximumWeight, MaxScheduledPerBlock

## Preimage (index 2)
**Storage**: StatusFor, RequestStatusFor, PreimageFor

## Timestamp (index 3)
**Storage**: Now, DidUpdate
**Constants**: MinimumPeriod

## Balances (index 4)
**Storage**: TotalIssuance, InactiveIssuance, Account, Locks, Reserves, Holds, Freezes
**Constants**: ExistentialDeposit, MaxLocks, MaxReserves, MaxFreezes

## TransactionPayment (index 5)
**Storage**: NextFeeMultiplier, StorageVersion, TxPaymentCredit
**Constants**: OperationalFeeMultiplier

## Authorship (index 6)
**Storage**: Author

## Offences (index 8)
**Storage**: Reports, ConcurrentReportsIndex

## Historical (index 9)
**Storage**: HistoricalSessions, StoredRange

## Babe (index 10)
**Storage**: EpochIndex, Authorities, GenesisSlot, CurrentSlot, Randomness, PendingEpochConfigChange, NextRandomness, NextAuthorities, SegmentIndex, UnderConstruction, Initialized, AuthorVrfRandomness, EpochStart, Lateness, EpochConfig, NextEpochConfig, SkippedEpochs
**Constants**: EpochDuration, ExpectedBlockTime, MaxAuthorities, MaxNominators

## Session (index 11)
**Storage**: Validators, CurrentIndex, QueuedChanged, QueuedKeys, DisabledValidators, NextKeys, KeyOwner, ExternallySetKeys
**Constants**: KeyDeposit

## AuthorityDiscovery (index 13)
**Storage**: Keys, NextKeys

## Treasury (index 14)
**Storage**: ProposalCount, Proposals, Deactivated, Approvals, SpendCount, Spends, LastSpendPeriod
**Constants**: SpendPeriod, Burn, PalletId, MaxApprovals, PayoutPeriod, pot_account

## ConvictionVoting (index 15)
**Storage**: VotingFor, ClassLocksFor
**Constants**: MaxVotes, VoteLockingPeriod

## Referenda (index 16)
**Storage**: ReferendumCount, ReferendumInfoFor, TrackQueue, DecidingCount, MetadataOf
**Constants**: SubmissionDeposit, MaxQueued, UndecidingTimeout, AlarmInterval, Tracks

## Origins (index 17)

## Bounties (index 25)
**Storage**: BountyCount, Bounties, BountyDescriptions, BountyApprovals
**Constants**: BountyDepositBase, BountyDepositPayoutDelay, BountyUpdatePeriod, CuratorDepositMultiplier, CuratorDepositMax, CuratorDepositMin, BountyValueMinimum, DataDepositPerByte, MaximumReasonLength

## ChildBounties (index 26)
**Storage**: ChildBountyCount, ParentChildBounties, ParentTotalChildBounties, ChildBounties, ChildBountyDescriptionsV1, V0ToV1ChildBountyIds, ChildrenCuratorFees
**Constants**: MaxActiveChildBountyCount, ChildBountyValueMinimum

## Utility (index 30)
**Constants**: batched_calls_limit

## Multisig (index 31)
**Storage**: Multisigs
**Constants**: DepositBase, DepositFactor, MaxSignatories

## Proxy (index 32)
**Storage**: Proxies, Announcements
**Constants**: ProxyDepositBase, ProxyDepositFactor, MaxProxies, MaxPending, AnnouncementDepositBase, AnnouncementDepositFactor

## Identity (index 33)
**Storage**: IdentityOf, UsernameOf, SuperOf, SubsOf, Registrars, AuthorityOf, UsernameInfoOf, PendingUsernames, UnbindingUsernames
**Constants**: BasicDeposit, ByteDeposit, UsernameDeposit, SubAccountDeposit, MaxSubAccounts, MaxRegistrars, PendingUsernameExpiration, UsernameGracePeriod, MaxSuffixLength, MaxUsernameLength

## Sudo (index 50)
**Storage**: Key

## Vesting (index 51)
**Storage**: Vesting, StorageVersion
**Constants**: MinVestedTransfer, MaxVestingSchedules

## Aggregate (index 81)
**Storage**: NextDomainId, Domains, SubmittersAllowlist, Published
**Constants**: AggregationSize, MaxPendingPublishQueueSize

## TokenClaim (index 83)
**Storage**: Beneficiaries, CounterForBeneficiaries, TotalClaimable, ClaimActive, ClaimId, PalletAccountId
**Constants**: PalletId, MaxBeneficiaries, MaxClaimMessageLength, MaxOpBeneficiaries, EthMsgSeparator

## Crl (index 84)
**Storage**: CertificateAuthorities, Revoked
**Constants**: MaxCaNameLength

## HasStation (index 85)
**Storage**: HtlcsByHashLock, HtlcWorkCommitments, HashLockById, HtlcCounter, CrossChainMeta, RegisteredRelayers, HtlcCreators, RelayerCount, SettlementPaused, ChainDivergencePct, LastCircuitBreakTrigger, PendingCommits, Escrows, EscrowCounter, EscrowsV1, AssetEscrowCounter, EscrowApprovals, ControlledEscrowControllers, ControlledEscrowRemaining
**Constants**: MaxRelayers, HtlcBurnShare, TimelockSymmetrySafetyMargin, BtcBlockTimeInFlopBlocks, FinalityFreezeThreshold, MaxFinalityStall

## FlopPoui (index 86)
**Storage**: TotalGnWeight, ProofCount, ProcessedTasks, TaskFeeReserve, ValidatorAttestationThreshold, PendingVerifications, PendingDecodePolicies, PendingPouiTeeProfiles, PendingProofsCount, SubmissionsPerEpoch, CurrentEpoch, BlacklistedMiners, MinerHardwareId, SlashingStats, RateLimitedRejections, WeightCapRejections, GnTripwireEnforced, GnTripwireRejections
**Constants**: DefaultValidatorAttestationThreshold

## HwCalibration (index 87)
**Storage**: AttestedGpuInventory, SkuCeilings, BenchmarkBurstCaps, RecoveryRenewals, CalibrationFingerprints, CalibrationVersions, LastInitialCalibration, DeclaredGpuInventories, HardwareRevalidationAt, PendingHardwareAttestation
**Constants**: BlocksPerDay, MinVerifiedJobs, MinBurstBlocks, MinUtilizationPpm, ProvisionalDiscountPpm, CalibrationLeaseBlocks, RenewalMinVerifiedJobs, RenewalMaxAgeBlocks, MinRecalibrationIntervalBlocks, MaxGpuInventoryEntries, MaxSoftCapGnPerSec

## WorkVesting (index 88)
**Storage**: Escrows, CurrentEpochGn, LastEpochGn, EpochStartBlock, BlackoutCounter, ActiveMiners, TotalEscrowed
**Constants**: TreasuryAccount, BlocksPerEpoch, BlackoutBlockThreshold, RatePrecision, MaxVestingMiners

## SyntheticTasks (index 89)
**Storage**: GhostTasks, PendingTaskHashes, MinerGhostStatsStore, ResolvedGhostTasks, ResolvedGhostTaskRing, ResolvedGhostTaskCursor, CalibrationJobs, ResolvedCalibrationJobs, ResolvedCalibrationJobRing, ResolvedCalibrationJobCursor, GhostTaskProfiles, PreliminaryVerdicts, PreliminaryVerdictHashes, GhostAppeals, TotalIssued, TotalCompleted, TotalExpired, TotalIncorrect
**Constants**: MaxPendingTasks, MaxProcessPerBlock, DefaultDeadlineBlocks, MaxResolvedGhostTasks, MaxResolvedCalibrationJobs, GhostCanaryProfile, AppealWindowBlocks

## Attest (index 90)
**Storage**: Profiles
**Constants**: MaxVerifierSetMembers, MaxClaimSignatures

## AirdropVesting (index 91)
**Storage**: AirdropGrants, TotalFrozen, ActiveGrantCount, TotalGrantsCreated
**Constants**: VestingDurationBlocks, MaxBatchSize

## BlockRewards (index 92)
**Storage**: PeriodIndex, PeriodCredit, Frozen, TotalPeriodGn, LastDistributionBlock, GnDecayFactor, TotalMinerRewards, TotalValidatorRewards, TotalAgentRewards, TotalStakerRewards
**Constants**: ValidatorRewardAccount, DistributionPeriodBlocks, InitialRewardPerBlock, HalvingIntervalBlocks, MaxHalvings, PayoutWeightBudget

## FlopSubsidy (index 93)
**Storage**: SubsidyEndBlock, TotalLabsSubsidy, TotalFoundationSubsidy, SubsidyActive, LabsAccount, FoundationAccount

## FlopSessionKeys (index 94)
**Storage**: Sessions, DelegateSessions, SessionCount, DelegateSessionCount, TotalSessions, CircuitBreakers, RotationHistory, SessionNonces
**Constants**: MaxSessionsPerOwner, MaxSessionsPerDelegate, MaxAllowedPallets, MaxSessionDuration, SessionEpochLength, CircuitBreakerPeriod, CircuitBreakerMaxTxs, CircuitBreakerMaxSpend, MaxSessionRotationsPerHour, BlocksPerHour

## AgentWallet (index 95)
**Storage**: Wallets, WalletCount, TotalWallets, WalletFunds, SponsoredSettlements, ConsumedSponsoredPayments, RevokedSponsoredPayments
**Constants**: MaxAllowedDestinations, EpochLength, MaxWalletsPerOwner

## Validators (index 96)
**Storage**: MinimumValidatorStake, CurrentEpoch, ValueCoupledStakeFloor, Validators, ScoreSamples, ActiveValidators, ActiveStakes, InferenceFeeStatus, InferenceFeesActivated, InferenceFeeGlobal, InferenceFeeSeats, InferenceFeePositions, InferenceFeeCredits, InferenceFeeRoster, InferenceFeeExcludedRoster, InferenceFeeGeneration, InferenceFeeInitializationGeneration, InferenceFeeInitializationCursor, InferenceFeeInitializationPlan, InferenceFeeInitializationRoster, InferenceFeeFailure, LastVerifiedWork, ValidatorQueue, SlashingHistory, Blacklist, TotalSlashed, TotalBurned, Delegations, UnbondingDelegations, TotalDelegatedStake, Jailed, LastRotationBlock, NextSponsorPositionId, LegacyOverlapPositions, LegacyOverlapCount, SponsorOverlapScanned, SponsorOverlapScanCursor, SponsorPositions, SponsorPositionsBySponsor, SponsorPositionsByValidator, SponsoredStakeByValidator, LedgerBackfill
**Constants**: InferenceFeeInitializationBatch, InitialMinimumStake, GrowthNumerator, GrowthDenominator, BlocksPerYear, MaxSlotsPerEntity, MinSelfStakeRatio, MaxDelegators, RotationIntervalBlocks, ValidatorsToEject, ValidatorsToPromote, ActiveSetCap, MinActiveValidators, RotationChurnPercent, MinScoredSamples, EjectionCooldownBlocks, ScoreDecayPerRotation, MinDelegation, UnbondingPeriodBlocks, WorkRecencyWindow, JailDowntimeBlocks, MinJailBlocks, ExtendedDowntimeBlocks, ExtendedDowntimeSlash, SponsoredSelfStake

## MinerStaking (index 97)
**Storage**: Miners, RetiredMiners, Delegators, DelegatorStakeMap, UnbondingRequests, TotalMiners, TotalStake, MinerBusyCount, BlacklistedHardwareIds, NextSponsorPositionId, LegacyOverlapPositions, LegacyOverlapCount, SponsorOverlapScanned, SponsorOverlapScanCursor, SponsorPositions, SponsorPositionsBySponsor, SponsorPositionsByMiner, SponsoredStakeByMiner, LedgerBackfill
**Constants**: MinMinerSelfStake, MaxDelegatorsPerMiner, CapacityStakePerGflop, RevocationLatencyBlocks, SurgeStakeMultiplierPpm, SponsoredSelfStake

## MinerSlashing (index 100)
**Storage**: Blacklist, SlashingHistory, StrikeRecords, TotalMinersSlashed, TotalBurned

## DelegationCap (index 98)
**Storage**: TotalDelegatedStake, ValidatorCount
**Constants**: MaxDelegationMultiplier

## EmergencyOverride (index 99)
**Storage**: PendingOverrideStorage, LastOverrideBlock, TotalOverrides, TotalExecuted, TotalCancelled
**Constants**: TimelockBlocks, CooldownBlocks, MaxReasonLength, MaxCallSize

## ModelRegistry (index 101)
**Storage**: Models, ModelWorkloadClasses, ModelCount, MarketStates, CurrentEpoch, ModelStats, ModelsByTaskType, ModelsByMiner, ModelLicenses, ModelVersions, PendingBenchmarks, MeasuredRoots, WeightMleCommitments, ModelMeteringBands, ModelArchHashes, EnforceMeasuredRoot, ModelWeightsRef, ModelWeightSegments, WeightHolds, ModelMirrors, AllowedDecodePolicies, AdmissionRequirements, Qualifications, QualificationProfiles, QualificationCustody, QualificationCheckers, QualificationOptIns, QualificationAssignments, QualificationApprovals

## ModelRegistrars (index 109)
**Storage**: Members, Prime

## CalibrationOracles (index 110)
**Storage**: Members, Prime

## DaRegistry (index 102)
**Storage**: Blobs, Audits, AuditProfiles, PendingAudits, MissedAudits, PendingMissedAudits, RepairHealth, RepairCoverage, PendingRepairs, ProviderLoad, Endpoints, CustodyEnrollment, CustodyRequired, CustodyConfirmations, CustodyGeneration, TotalBlobs, TotalBytesStored, TotalDepositsHeld, DepositPerByteValue, ReplicationFactorValue, TotalAuditsIssued, TotalAuditsPassed, TotalAuditsMissed, TotalAuditSlashesEnacted
**Constants**: DaAuditProfile, ReplicationFactor, MaxReplicas, EphemeralRetention, AuditDeadline, MaxPendingAudits, MaxAuditsPerBlock, DepositPerByte, LeaseTermUnit, DefaultLeaseTerm, LeaseExpiryWarning, LeaseGracePeriod, MaxEndpointBytes, EndpointDeposit, CustodyWindow

## Assets (index 150)
**Storage**: Asset, Account, Approvals, Metadata, Reserves, NextAssetId
**Constants**: RemoveItemsLimit, AssetDeposit, AssetAccountDeposit, MetadataDepositBase, MetadataDepositPerByte, ApprovalDeposit, StringLimit

## Holder (index 151)
**Storage**: Holds, BalancesOnHold

## Ledger (index 152)
**Storage**: Instruments, CounterForInstruments, MinerUnlocks, Credits, CounterForCredits, Holds, CounterForHolds
**Constants**: MaxInstruments, MaxCredits, MaxHolds

## Campaign (index 153)
**Storage**: Campaign, ObservedTime

## RetainedBootstrap (index 154)
**Storage**: Configuration, BootstrappedAt

## RetainedMint (index 156)
**Storage**: Cutoff, Pending, CounterForPending

## ComputeChannel (index 103)
**Storage**: Channels, FcuServiceProfiles, FcuServiceQualifications, FcuServiceProfileStatus, FcuBlockTimestamp, ForwardOfferEconomics, ForwardBidEconomics, ForwardEconomics, ForwardListings, ForwardListingNonce, ChannelAuthoredOpenedAt, Disputes, ToplocModelTolerance, ToplocModelBandConstants, SettlementClasses, SettlementTariffPay, ChannelPricePerGn, LegacySpotRateEligibilityEnabled, LegacyTariffEligibilityEnabled, SettlementTariffInitialized, SettledTurns, SettledTurnIndices, ToplocMismatchProfiles, ChannelAssuranceClass, ChannelToplocEvidence, SessionEvidenceRegistrations, ToplocEscalations, FailedAcks, UsedOfferNonces, FailedOfferOpens, FcuEmpiricalParameters, FcuMassSlashPaused, FcuPrimaryAdmissionsPaused, ForwardBidSeals, ForwardBidEpochEntropy, FundedForwardOffers, ForwardPositions, ForwardChannelsByMiner, ForwardHolderUnits, ForwardHolderCount, ForwardDistributions, ForwardDraws, ForwardActiveUnits, ForwardHolderActiveUnits, ForwardDrawCount, ForwardBids, ForwardBidClaims, UsedForwardBidNonces, TotalEscrowReserved, TotalMinerPaid, TotalBurned, TotalRefunded, TotalGnCredited, TotalForwardBondLocked, TotalForwardBondReleased, TotalForwardBondSlashed, TotalAuditEarmarked, TotalAuditPaid, AuditClaimed, ActiveReservationCount, ChannelCalibrationSnapshots, MinerCapacityReservationRate, MinerCapacityReservations, AggregatedCapacityReservations, ChannelModelArch, ChannelDecodePolicies, ChannelWireProfiles, ChannelFeeProfiles, ChallengeWindowExtensions
**Constants**: PalletId, MaxForwardChannelsPerMiner, MaxCapacityReservationsPerMiner, MaxUnconsentedSessionBlocks, UnconsentedReservationTariff, MaxForwardHolders, MaxForwardDraws, ForwardBidCommitWindow, ForwardBidRevealWindow, MaxForwardBidClaimants, MinCertificatePremiumPpm, SampledAuditAlphaPpm, SampledAuditCheckpointTurns, MaxSessionActivationBytes, FinalityLagWarn, FinalityFreezeThreshold, MaxFinalityStall, DaRetention, DisputeWindow, ChallengerBond, DisputeResponseWindow, RefundPenalty, AuditForfeitSlashPpm, AuditFeeSplitPpm, InferenceFeeMinerSharePpt, InferenceFeeValidatorSharePpt, AuditFeePerTurn, AckWindow, MaxActiveReservationsBase, EscrowPerReservationSlot, MinForceOpenEscrowForFailedAck, SoftTierSpotCheckRatePpm, ValidatorAttestationThreshold, ToplocMismatchProfile, ToplocEscalationWindow, MaxSettlementTurns, MaxMerklePathLen, BasePerTurn, CTurnFixed, SessionEvidenceInclusionFeeCap

## MeteringVerifier (index 107)
**Storage**: GuestImageId, GuestPinEpoch, CertPinEpoch, HybridProfiles, HybridCerts, HybridCertEpoch, HybridChannelCerts, HybridSessionCerts, VerifiedCerts
**Constants**: MaxReceiptLen

## Aleph (index 104)
**Storage**: PendingCommitteeSeed, CurrentCommittee, AuthorityKeys, LastFinalized
**Constants**: MaxCommittee, EpochBlocks, CommitteeSeedLookaheadBlocks, CommitteeSeedWindowBlocks

## EmergencyPause (index 105)
**Storage**: PausedPallets, GlobalPause, PausedCount
**Constants**: DefaultPauseDuration, MaxPauseDuration, MaxPausedPallets, MaxPalletNameLen, MaxReasonLength

## AgentIdentity (index 106)
**Storage**: Agents, AgentsByOwner, AgentsByCapability, DidToAgent, AgentCount, NextAgentId, GlobalStats, AgentLicenses

## CommonVerifiers (index 160)

## SettlementGroth16Pallet (index 161)
**Storage**: Disabled, Vks, Tickets

## SettlementRisc0Pallet (index 162)
**Storage**: Disabled, Vks, Tickets

## SettlementUltraplonkPallet (index 163)
**Storage**: Disabled, Vks, Tickets

## SettlementPlonky2Pallet (index 165)
**Storage**: Disabled, Vks, Tickets

## SettlementFFlonkPallet (index 166)
**Storage**: Disabled, Vks, Tickets

## SettlementSp1Pallet (index 167)
**Storage**: Disabled, Vks, Tickets

## SettlementUltrahonkPallet (index 168)
**Storage**: Disabled, Vks, Tickets

## SettlementEzklPallet (index 169)
**Storage**: Disabled, Vks, Tickets

## SettlementTeePallet (index 170)
**Storage**: Disabled, Vks, Tickets

