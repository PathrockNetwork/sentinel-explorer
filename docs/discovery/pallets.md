# FLOP runtime pallet inventory

Audited 2026-12-09T01:28:36.648Z against `https://testnet.flop.network` — specVersion 16859209, metadata V14.
Names, fields and types are as reported by the chain's own metadata; nothing here is inferred.
Field-level detail for the compute-native pallets lives in [compute-surface.md](./compute-surface.md).

## System (index 0)

- Storage (20): Account, ExtrinsicCount, InherentsApplied, BlockWeight, BlockSize, BlockHash, ExtrinsicData, Number, ParentHash, Digest, Events, EventCount, EventTopics, LastRuntimeUpgrade, BlocksTillUpgrade, UpgradedToU32RefCount, UpgradedToTripleRefCount, ExecutionPhase, AuthorizedUpgrade, ExtrinsicWeightReclaimed
- Calls (12): remark, set_heap_pages, set_code, set_code_without_checks, set_storage, kill_storage, kill_prefix, remark_with_event, __Unused8, authorize_upgrade, authorize_upgrade_without_checks, apply_authorized_upgrade
- Events (8): ExtrinsicSuccess, ExtrinsicFailed, CodeUpdated, NewAccount, KilledAccount, Remarked, UpgradeAuthorized, RejectedInvalidAuthorizedUpgrade
- Errors (9): InvalidSpecName, SpecVersionNeedsToIncrease, FailedToExtractRuntimeVersion, NonDefaultComposite, NonZeroRefCount, CallFiltered, MultiBlockMigrationsOngoing, NothingAuthorized, Unauthorized
- Constants (6): BlockWeights, BlockLength, BlockHashCount, DbWeight, Version, SS58Prefix

## Scheduler (index 1)

- Storage (4): IncompleteSince, Agenda, Retries, Lookup
- Calls (10): schedule, cancel, schedule_named, cancel_named, schedule_after, schedule_named_after, set_retry, set_retry_named, cancel_retry, cancel_retry_named
- Events (10): Scheduled, Canceled, Dispatched, RetrySet, RetryCancelled, CallUnavailable, PeriodicFailed, RetryFailed, PermanentlyOverweight, AgendaIncomplete
- Errors (5): FailedToSchedule, NotFound, TargetBlockNumberInPast, RescheduleNoChange, Named
- Constants (2): MaximumWeight, MaxScheduledPerBlock

## Preimage (index 2)

- Storage (3): StatusFor, RequestStatusFor, PreimageFor
- Calls (5): note_preimage, unnote_preimage, request_preimage, unrequest_preimage, ensure_updated
- Events (3): Noted, Requested, Cleared
- Errors (8): TooBig, AlreadyNoted, NotAuthorized, NotNoted, Requested, NotRequested, TooMany, TooFew

## Timestamp (index 3)

- Storage (2): Now, DidUpdate
- Calls (1): set
- Constants (1): MinimumPeriod

## Balances (index 4)

- Storage (7): TotalIssuance, InactiveIssuance, Account, Locks, Reserves, Holds, Freezes
- Calls (11): transfer_allow_death, __Unused1, force_transfer, transfer_keep_alive, transfer_all, force_unreserve, upgrade_accounts, __Unused7, force_set_balance, force_adjust_total_issuance, burn
- Events (30): Endowed, DustLost, Transfer, BalanceSet, Reserved, Unreserved, ReserveRepatriated, Deposit, Withdraw, Slashed, Minted, MintedCredit, Burned, BurnedDebt, Suspended, Restored, Upgraded, Issued, Rescinded, Locked, Unlocked, Frozen, Thawed, TotalIssuanceForced, Held, BurnedHeld, TransferOnHold, TransferAndHold, Released, Unexpected
- Errors (12): VestingBalance, LiquidityRestrictions, InsufficientBalance, ExistentialDeposit, Expendability, ExistingVestingSchedule, DeadAccount, TooManyReserves, TooManyHolds, TooManyFreezes, IssuanceDeactivated, DeltaZero
- Constants (4): ExistentialDeposit, MaxLocks, MaxReserves, MaxFreezes

## TransactionPayment (index 5)

- Storage (3): NextFeeMultiplier, StorageVersion, TxPaymentCredit
- Events (1): TransactionFeePaid
- Constants (1): OperationalFeeMultiplier

## Authorship (index 6)

- Storage (1): Author

## Offences (index 8)

- Storage (2): Reports, ConcurrentReportsIndex
- Events (1): Offence

## Historical (index 9)

- Storage (2): HistoricalSessions, StoredRange
- Events (2): RootStored, RootsPruned

## Babe (index 10)

- Storage (17): EpochIndex, Authorities, GenesisSlot, CurrentSlot, Randomness, PendingEpochConfigChange, NextRandomness, NextAuthorities, SegmentIndex, UnderConstruction, Initialized, AuthorVrfRandomness, EpochStart, Lateness, EpochConfig, NextEpochConfig, SkippedEpochs
- Calls (3): report_equivocation, report_equivocation_unsigned, plan_config_change
- Errors (4): InvalidEquivocationProof, InvalidKeyOwnershipProof, DuplicateOffenceReport, InvalidConfiguration
- Constants (4): EpochDuration, ExpectedBlockTime, MaxAuthorities, MaxNominators

## Session (index 11)

- Storage (8): Validators, CurrentIndex, QueuedChanged, QueuedKeys, DisabledValidators, NextKeys, KeyOwner, ExternallySetKeys
- Calls (2): set_keys, purge_keys
- Events (4): NewSession, NewQueued, ValidatorDisabled, ValidatorReenabled
- Errors (5): InvalidProof, NoAssociatedValidatorId, DuplicatedKey, NoKeys, NoAccount
- Constants (1): KeyDeposit

## AuthorityDiscovery (index 13)

- Storage (2): Keys, NextKeys

## Treasury (index 14)

- Storage (7): ProposalCount, Proposals, Deactivated, Approvals, SpendCount, Spends, LastSpendPeriod
- Calls (9): __Unused0, __Unused1, __Unused2, spend_local, remove_approval, spend, payout, check_status, void_spend
- Events (12): Spending, Awarded, Burnt, Rollover, Deposit, SpendApproved, UpdatedInactive, AssetSpendApproved, AssetSpendVoided, Paid, PaymentFailed, SpendProcessed
- Errors (11): InvalidIndex, TooManyApprovals, InsufficientPermission, ProposalNotApproved, FailedToConvertBalance, SpendExpired, EarlyPayout, AlreadyAttempted, PayoutError, NotAttempted, Inconclusive
- Constants (6): SpendPeriod, Burn, PalletId, MaxApprovals, PayoutPeriod, pot_account

## ConvictionVoting (index 15)

- Storage (2): VotingFor, ClassLocksFor
- Calls (6): vote, delegate, undelegate, unlock, remove_vote, remove_other_vote
- Events (5): Delegated, Undelegated, Voted, VoteRemoved, VoteUnlocked
- Errors (12): NotOngoing, NotVoter, NoPermission, NoPermissionYet, AlreadyDelegating, AlreadyVoting, InsufficientFunds, NotDelegating, Nonsense, MaxVotesReached, ClassNeeded, BadClass
- Constants (2): MaxVotes, VoteLockingPeriod

## Referenda (index 16)

- Storage (5): ReferendumCount, ReferendumInfoFor, TrackQueue, DecidingCount, MetadataOf
- Calls (9): submit, place_decision_deposit, refund_decision_deposit, cancel, kill, nudge_referendum, one_fewer_deciding, refund_submission_deposit, set_metadata
- Events (16): Submitted, DecisionDepositPlaced, DecisionDepositRefunded, DepositSlashed, DecisionStarted, ConfirmStarted, ConfirmAborted, Confirmed, Approved, Rejected, TimedOut, Cancelled, Killed, SubmissionDepositRefunded, MetadataSet, MetadataCleared
- Errors (14): NotOngoing, HasDeposit, BadTrack, Full, QueueEmpty, BadReferendum, NothingToDo, NoTrack, Unfinished, NoPermission, NoDeposit, BadStatus, PreimageNotExist, PreimageStoredWithDifferentLength
- Constants (5): SubmissionDeposit, MaxQueued, UndecidingTimeout, AlarmInterval, Tracks

## Origins (index 17)


## Bounties (index 25)

- Storage (4): BountyCount, Bounties, BountyDescriptions, BountyApprovals
- Calls (11): propose_bounty, approve_bounty, propose_curator, unassign_curator, accept_curator, award_bounty, claim_bounty, close_bounty, extend_bounty_expiry, approve_bounty_with_curator, poke_deposit
- Events (12): BountyProposed, BountyRejected, BountyBecameActive, BountyAwarded, BountyClaimed, BountyCanceled, BountyExtended, BountyApproved, CuratorProposed, CuratorUnassigned, CuratorAccepted, DepositPoked
- Errors (12): InsufficientProposersBalance, InvalidIndex, ReasonTooBig, UnexpectedStatus, RequireCurator, InvalidValue, InvalidFee, PendingPayout, Premature, HasActiveChildBounty, TooManyQueued, NotProposer
- Constants (9): BountyDepositBase, BountyDepositPayoutDelay, BountyUpdatePeriod, CuratorDepositMultiplier, CuratorDepositMax, CuratorDepositMin, BountyValueMinimum, DataDepositPerByte, MaximumReasonLength

## ChildBounties (index 26)

- Storage (7): ChildBountyCount, ParentChildBounties, ParentTotalChildBounties, ChildBounties, ChildBountyDescriptionsV1, V0ToV1ChildBountyIds, ChildrenCuratorFees
- Calls (7): add_child_bounty, propose_curator, accept_curator, unassign_curator, award_child_bounty, claim_child_bounty, close_child_bounty
- Events (4): Added, Awarded, Claimed, Canceled
- Errors (3): ParentBountyNotActive, InsufficientBountyBalance, TooManyChildBounties
- Constants (2): MaxActiveChildBountyCount, ChildBountyValueMinimum

## Utility (index 30)

- Calls (8): batch, as_derivative, batch_all, dispatch_as, force_batch, with_weight, if_else, dispatch_as_fallible
- Events (8): BatchInterrupted, BatchCompleted, BatchCompletedWithErrors, ItemCompleted, ItemFailed, DispatchedAs, IfElseMainSuccess, IfElseFallbackCalled
- Errors (1): TooManyCalls
- Constants (1): batched_calls_limit

## Multisig (index 31)

- Storage (1): Multisigs
- Calls (5): as_multi_threshold_1, as_multi, approve_as_multi, cancel_as_multi, poke_deposit
- Events (5): NewMultisig, MultisigApproval, MultisigExecuted, MultisigCancelled, DepositPoked
- Errors (14): MinimumThreshold, AlreadyApproved, NoApprovalsNeeded, TooFewSignatories, TooManySignatories, SignatoriesOutOfOrder, SenderInSignatories, NotFound, NotOwner, NoTimepoint, WrongTimepoint, UnexpectedTimepoint, MaxWeightTooLow, AlreadyStored
- Constants (3): DepositBase, DepositFactor, MaxSignatories

## Proxy (index 32)

- Storage (2): Proxies, Announcements
- Calls (11): proxy, add_proxy, remove_proxy, remove_proxies, create_pure, kill_pure, announce, remove_announcement, reject_announcement, proxy_announced, poke_deposit
- Events (7): ProxyExecuted, PureCreated, PureKilled, Announced, ProxyAdded, ProxyRemoved, DepositPoked
- Errors (8): TooMany, NotFound, NotProxy, Unproxyable, Duplicate, NoPermission, Unannounced, NoSelfProxy
- Constants (6): ProxyDepositBase, ProxyDepositFactor, MaxProxies, MaxPending, AnnouncementDepositBase, AnnouncementDepositFactor

## Identity (index 33)

- Storage (9): IdentityOf, UsernameOf, SuperOf, SubsOf, Registrars, AuthorityOf, UsernameInfoOf, PendingUsernames, UnbindingUsernames
- Calls (24): add_registrar, set_identity, set_subs, clear_identity, request_judgement, cancel_request, set_fee, set_account_id, set_fields, provide_judgement, kill_identity, add_sub, rename_sub, remove_sub, quit_sub, add_username_authority, remove_username_authority, set_username_for, accept_username, remove_expired_approval, set_primary_username, unbind_username, remove_username, kill_username
- Events (22): IdentitySet, IdentityCleared, IdentityKilled, JudgementRequested, JudgementUnrequested, JudgementGiven, RegistrarAdded, SubIdentityAdded, SubIdentitiesSet, SubIdentityRenamed, SubIdentityRemoved, SubIdentityRevoked, AuthorityAdded, AuthorityRemoved, UsernameSet, UsernameQueued, PreapprovalExpired, PrimaryUsernameSet, DanglingUsernameRemoved, UsernameUnbound, UsernameRemoved, UsernameKilled
- Errors (30): TooManySubAccounts, NotFound, NotNamed, EmptyIndex, FeeChanged, NoIdentity, StickyJudgement, JudgementGiven, InvalidJudgement, InvalidIndex, InvalidTarget, TooManyRegistrars, AlreadyClaimed, NotSub, NotOwned, JudgementForDifferentIdentity, JudgementPaymentFailed, InvalidSuffix, NotUsernameAuthority, NoAllocation, InvalidSignature, RequiresSignature, InvalidUsername, UsernameTaken, NoUsername, NotExpired, TooEarly, NotUnbinding, AlreadyUnbinding, InsufficientPrivileges
- Constants (10): BasicDeposit, ByteDeposit, UsernameDeposit, SubAccountDeposit, MaxSubAccounts, MaxRegistrars, PendingUsernameExpiration, UsernameGracePeriod, MaxSuffixLength, MaxUsernameLength

## Sudo (index 50)

- Storage (1): Key
- Calls (5): sudo, sudo_unchecked_weight, set_key, sudo_as, remove_key
- Events (4): Sudid, KeyChanged, KeyRemoved, SudoAsDone
- Errors (1): RequireSudo

## Vesting (index 51)

- Storage (2): Vesting, StorageVersion
- Calls (6): vest, vest_other, vested_transfer, force_vested_transfer, merge_schedules, force_remove_vesting_schedule
- Events (3): VestingCreated, VestingUpdated, VestingCompleted
- Errors (5): NotVesting, AtMaxVestingSchedules, AmountLow, ScheduleIndexOutOfBounds, InvalidScheduleParams
- Constants (2): MinVestedTransfer, MaxVestingSchedules

## Aggregate (index 81)

- Storage (4): NextDomainId, Domains, SubmittersAllowlist, Published
- Calls (7): aggregate, register_domain, hold_domain, unregister_domain, set_total_delivery_fee, allowlist_proof_submitters, remove_proof_submitters
- Events (7): NewDomain, DomainStateChanged, NewProof, AggregationComplete, NewAggregationReceipt, CannotAggregate, DomainFull
- Errors (6): UnknownDomainId, InvalidAggregationId, InvalidDomainParams, InvalidDomainState, MissedDeliveryOwnership, NextAggregationIdUnavailable
- Constants (2): AggregationSize, MaxPendingPublishQueueSize

## TokenClaim (index 83)

- Storage (6): Beneficiaries, CounterForBeneficiaries, TotalClaimable, ClaimActive, ClaimId, PalletAccountId
- Calls (8): begin_claim, claim, claim_for, add_beneficiaries, end_claim, remove_beneficiaries, claim_ethereum, claim_ethereum_for
- Events (5): ClaimStarted, Claimed, ClaimEnded, BeneficiariesRemoved, NoMoreBeneficiaries
- Errors (10): AlreadyStarted, NotEligible, NothingToClaim, MaxNumBeneficiariesReached, TooManyBeneficiaries, AlreadyPresent, AlreadyEnded, NonEmptyBeneficiaries, BadSignature, InvalidClaimMessage
- Constants (5): PalletId, MaxBeneficiaries, MaxClaimMessageLength, MaxOpBeneficiaries, EthMsgSeparator

## Crl (index 84)

- Storage (2): CertificateAuthorities, Revoked
- Calls (3): register_ca, unregister_ca, update_crl
- Events (3): CaRegistered, CaUnregistered, CrlUpdated
- Errors (19): CaNameTooLong, CaNameEmpty, RootCertEmpty, CaAlreadyRegistered, CaNotFound, MaxCasReached, RootCertTooLarge, CrlPemTooLarge, CertChainPemTooLarge, CrlValidationError, TooManyRevokedCerts, IssuerTooLarge, SerialNumberTooLarge, CrlTooLarge, NotNewerCrl, TooManyIssuers, EmptyCrl, CrlDerTooLarge, CertChainDerTooLarge
- Constants (1): MaxCaNameLength

## HasStation (index 85)

- Storage (19): HtlcsByHashLock, HtlcWorkCommitments, HashLockById, HtlcCounter, CrossChainMeta, RegisteredRelayers, HtlcCreators, RelayerCount, SettlementPaused, ChainDivergencePct, LastCircuitBreakTrigger, PendingCommits, Escrows, EscrowCounter, EscrowsV1, AssetEscrowCounter, EscrowApprovals, ControlledEscrowControllers, ControlledEscrowRemaining
- Calls (33): create_htlc, redeem_htlc, refund_htlc, check_htlc_status, create_cross_chain_htlc, relay_preimage, update_chain_divergence_extrinsic, register_relayer, unregister_relayer, create_htlc_commit, reveal_htlc, cancel_expired_commit, open_escrow, approve_escrow, satisfy_escrow, refund_escrow, create_htlc_for_work, redeem_htlc_with_receipt, create_near_htlc, __Unused19, __Unused20, __Unused21, __Unused22, __Unused23, __Unused24, __Unused25, __Unused26, __Unused27, __Unused28, __Unused29, open_asset_escrow, satisfy_asset_escrow, refund_asset_escrow
- Events (26): HtlcCreated, HtlcRedeemed, HtlcRefunded, CrossChainHtlcCreated, PreimageRelayed, RelayerRegistered, RelayerUnregistered, HtlcCommitCreated, HtlcRevealed, CommitExpired, CircuitBreakerTriggered, SettlementResumed, ChainDivergenceUpdated, EscrowOpened, EscrowApproved, EscrowReleased, PointWitnessRevealed, EscrowRefunded, ControlledEscrowReleased, ControlledEscrowSettled, HtlcWorkCreated, HtlcWorkClaimed, HtlcTimeoutBurned, AssetEscrowOpened, AssetEscrowReleased, AssetEscrowRefunded
- Errors (40): InsufficientBalance, InvalidHashLock, InvalidRewardAmount, HtlcNotFound, InvalidPreImage, InvalidTeeQuote, AlreadyRedeemed, AlreadySettled, TimeoutNotReached, NotARelayer, NotTheAgent, RelayerAlreadyRegistered, TooManyRelayers, NotCrossChainHtlc, CommitAlreadyExists, CommitNotFound, CommitAlreadyRevealed, CommitExpired, TimelockSymmetryViolation, FinalitySafeMode, PreimageMismatch, NotTheCommitter, SettlementPaused, ChainDivergenceTooHigh, EscrowNotFound, EscrowNotOpen, PolicyNotSatisfied, DeadlineNotReached, NotTheFunder, InvalidPolicy, InvalidEscrowAmount, EscrowExpired, NotAnApprover, InvalidPointStatement, NotEscrowController, EscrowAccountingMismatch, InvalidHtlcBurnShare, WorkCommitmentNotFound, InvalidAssetEscrow, UnsupportedEscrowAsset
- Constants (6): MaxRelayers, HtlcBurnShare, TimelockSymmetrySafetyMargin, BtcBlockTimeInFlopBlocks, FinalityFreezeThreshold, MaxFinalityStall

## FlopPoui (index 86)

- Storage (18): TotalGnWeight, ProofCount, ProcessedTasks, TaskFeeReserve, ValidatorAttestationThreshold, PendingVerifications, PendingDecodePolicies, PendingPouiTeeProfiles, PendingProofsCount, SubmissionsPerEpoch, CurrentEpoch, BlacklistedMiners, MinerHardwareId, SlashingStats, RateLimitedRejections, WeightCapRejections, GnTripwireEnforced, GnTripwireRejections
- Calls (18): __Unused0, __Unused1, register_hardware_key, reserved_idx_3, reserved_idx_4, submit_proof_for_verification, submit_validator_attestation, __Unused7, __Unused8, __Unused9, __Unused10, __Unused11, __Unused12, set_gn_tripwire_enforced, __Unused14, submit_validator_attestations, set_validator_attestation_threshold, submit_poui_tee_attest_claim
- Events (13): ProofSubmitted, GnTripwireRejected, GnTripwireEnforcementChanged, HardwareKeyRegistered, ProofPendingVerification, ValidatorAttestationReceived, ValidatorAttestationThresholdUpdated, VerificationExpired, MinerSlashed, MinerBlacklisted, ProofRejectedBlacklistedHardware, PouiTeeAttestClaimAccepted, PouiTeeAttestClaimRejected
- Errors (40): BatchTooLarge, VerificationFailed, ReplayDetected, InvalidPayload, TeeBridgeError, ProductionModeRequiresValidatorAttestation, ValidatorNotActive, PendingVerificationNotFound, InvalidValidatorSignature, ValidatorAttestationThresholdNotMet, ValidatorAttestationMismatch, InvalidValidatorAttestationThreshold, GnWeightMismatch, GnTripwireImplausible, ModelHashMismatch, OutputHashMismatch, HardwareIdHashMismatch, MeasuredRootRejected, MinerBlacklisted, MinerUnderCapacityBonded, CalibrationGnCapUnavailable, GnWeightExceedsCalibrationCap, SlashingFailed, GnWeightExceedsMaximum, GnWeightTooLow, EmptyProofsNotAllowed, EpochLimitReached, MinerNotRegistered, PendingProofsLimitExceeded, GnWeightExceedsEfficiencyCeiling, NoEfficiencyCeiling, DecodePolicyRejected, DecodePolicyHashMismatch, PouiTeeProfileNotPinned, InvalidPouiTeeAttestClaim, PouiTeeClaimSubjectMismatch, InvalidPouiTeeVerdict, NonSlashablePouiTeeVerdict, WorkloadClassRequired, MinerRetired
- Constants (1): DefaultValidatorAttestationThreshold

## HwCalibration (index 87)

- Storage (10): AttestedGpuInventory, SkuCeilings, BenchmarkBurstCaps, RecoveryRenewals, CalibrationFingerprints, CalibrationVersions, LastInitialCalibration, DeclaredGpuInventories, HardwareRevalidationAt, PendingHardwareAttestation
- Calls (9): record_attested_gpu_inventory, set_sku_ceiling, accept_benchmark_burst, renew_benchmark_cap, record_hardware_fingerprint, prune_expired_cap, declare_gpu_inventory, request_recovery_renewal, confirm_hardware_revalidation
- Events (9): AttestedGpuInventoryRecorded, SkuCeilingSet, BenchmarkBurstAccepted, BenchmarkCapRenewed, BenchmarkCapInvalidated, BenchmarkCapPruned, HardwareFingerprintRecorded, HardwareRevalidationAttested, RecoveryRenewalRequested
- Errors (25): InvalidBurstCap, TooFewVerifiedJobs, BurstTooShort, InsufficientBurstWork, UnverifiedThroughput, InsufficientCapacityBond, CapBelowReservedCapacity, RecalibrationTooSoon, InvalidGpuInventory, MissingSkuCeiling, InvalidSkuCeiling, InvalidRenewalWindow, InsufficientRenewalWork, NoAcceptedCap, InvalidHardwareFingerprint, CalibrationRecordStale, CalibrationRecordRetained, MinerNotRegistered, InvalidGpuInventoryRemark, BurstPredatesHardwareChange, HardwareAttestationRequired, UnexpectedHardwareDeclaration, CalibrationVersionChanged, CalibrationPredatesRecovery, CalibrationVersionExhausted
- Constants (11): BlocksPerDay, MinVerifiedJobs, MinBurstBlocks, MinUtilizationPpm, ProvisionalDiscountPpm, CalibrationLeaseBlocks, RenewalMinVerifiedJobs, RenewalMaxAgeBlocks, MinRecalibrationIntervalBlocks, MaxGpuInventoryEntries, MaxSoftCapGnPerSec

## WorkVesting (index 88)

- Storage (7): Escrows, CurrentEpochGn, LastEpochGn, EpochStartBlock, BlackoutCounter, ActiveMiners, TotalEscrowed
- Calls (4): create_grant, claim_unlocked, force_revoke_grant, force_create_grant
- Events (7): GrantCreated, TokensUnlocked, GrantFullyVested, GrantRevoked, EscrowSlashed, EpochRolledOver, BlackoutWarning
- Errors (11): AlreadyHasGrant, NoActiveGrant, CalibrationNotComplete, GrantAlreadyRevoked, NothingToClaim, TooManyVestingMiners, ZeroPledgeBaseline, FullyVested, MinerRetired, RetirementLiabilitiesOutstanding, GrantsDisabled
- Constants (5): TreasuryAccount, BlocksPerEpoch, BlackoutBlockThreshold, RatePrecision, MaxVestingMiners

## SyntheticTasks (index 89)

- Storage (18): GhostTasks, PendingTaskHashes, MinerGhostStatsStore, ResolvedGhostTasks, ResolvedGhostTaskRing, ResolvedGhostTaskCursor, CalibrationJobs, ResolvedCalibrationJobs, ResolvedCalibrationJobRing, ResolvedCalibrationJobCursor, GhostTaskProfiles, PreliminaryVerdicts, PreliminaryVerdictHashes, GhostAppeals, TotalIssued, TotalCompleted, TotalExpired, TotalIncorrect
- Calls (8): issue_ghost_task, batch_issue_ghost_tasks, submit_ghost_result, issue_calibration_job, submit_ghost_attest_claim, submit_ghost_appeal, resolve_ghost_appeal, batch_issue_calibration_jobs
- Events (11): GhostTaskIssued, GhostTaskCompleted, GhostTaskExpired, GhostTaskIncorrect, CalibrationJobIssued, CalibrationJobResolved, GhostTaskAttestClaimAccepted, GhostPreliminaryVerdict, GhostAppealSubmitted, GhostAppealResolved, GhostVerdictFinalized
- Errors (17): TaskAlreadyExists, TooManyPendingTasks, DeadlineInPast, EmptyBatch, BatchTooLarge, UnknownTask, MissingTaskProfile, ClaimSubjectMismatch, InvalidGhostCanaryReason, InvalidGhostProfile, AppealWindowClosed, NotTaskMiner, NoPreliminaryVerdict, NoEvidence, PreliminaryVerdictPending, MinerRetired, NotCalibrationJob
- Constants (7): MaxPendingTasks, MaxProcessPerBlock, DefaultDeadlineBlocks, MaxResolvedGhostTasks, MaxResolvedCalibrationJobs, GhostCanaryProfile, AppealWindowBlocks

## Attest (index 90)

- Storage (1): Profiles
- Calls (2): upsert_profile, submit_claim
- Events (2): ProfileUpserted, ClaimAccepted
- Errors (13): UnknownProfile, ProfileVersionMismatch, ProfileVersionNotIncreasing, EmptyVerifierSet, TooManyVerifierSetMembers, TooManySignatures, DuplicateVerifier, InvalidThreshold, EmptySignatures, ProfileIdMismatch, VerifierNotMember, InvalidSignature, QuorumNotMet
- Constants (2): MaxVerifierSetMembers, MaxClaimSignatures

## AirdropVesting (index 91)

- Storage (4): AirdropGrants, TotalFrozen, ActiveGrantCount, TotalGrantsCreated
- Calls (4): create_airdrop_grant, batch_create_airdrop_grants, claim_vested, update_miner_performance
- Events (4): AirdropGrantCreated, AirdropClaimed, MinerPerformanceUpdated, BatchGrantsCreated
- Errors (9): AlreadyHasGrant, NoGrant, AlreadyClaimed, CliffNotExpired, ZeroAmount, EmptyBatch, BatchTooLarge, NothingToClaim, InvalidPerformanceScore
- Constants (2): VestingDurationBlocks, MaxBatchSize

## BlockRewards (index 92)

- Storage (10): PeriodIndex, PeriodCredit, Frozen, TotalPeriodGn, LastDistributionBlock, GnDecayFactor, TotalMinerRewards, TotalValidatorRewards, TotalAgentRewards, TotalStakerRewards
- Calls (1): force_distribute
- Events (6): RewardsDistributed, MinerRewarded, AgentPoolRewarded, StakerPoolRewarded, MinerRewardFailed, DistributionFailed
- Errors (2): PeriodNotElapsed, PayoutInProgress
- Constants (6): ValidatorRewardAccount, DistributionPeriodBlocks, InitialRewardPerBlock, HalvingIntervalBlocks, MaxHalvings, PayoutWeightBudget

## FlopSubsidy (index 93)

- Storage (6): SubsidyEndBlock, TotalLabsSubsidy, TotalFoundationSubsidy, SubsidyActive, LabsAccount, FoundationAccount
- Calls (1): force_end_subsidies
- Events (2): SubsidyPaid, SubsidiesEnded
- Errors (2): RecipientNotConfigured, SubsidyScheduleExhausted

## FlopSessionKeys (index 94)

- Storage (8): Sessions, DelegateSessions, SessionCount, DelegateSessionCount, TotalSessions, CircuitBreakers, RotationHistory, SessionNonces
- Calls (6): create_session, revoke_session, execute_via_session, force_revoke, force_reset_circuit_breaker, update_session_limits
- Events (8): SessionCreated, SessionRevoked, SessionCallExecuted, SessionExpired, DailyCapReset, CircuitBreakerTripped, CircuitBreakerReset, SessionRotationLimited
- Errors (21): SessionAlreadyExists, SessionNotFound, SessionExpired, SessionRevoked, SpendingCapExceeded, PerTxLimitExceeded, DailyCapExceeded, PalletNotAllowed, TooManySessions, DurationTooLong, NotOwner, NotDelegate, SelfDelegation, CircuitBreakerTripped, SessionRotationLimited, InvalidSessionNonce, SessionNonceExhausted, RetiredSessionRecordMissing, PalletNameTooLong, TooManyAllowedPallets, SpendExceedsDeclared
- Constants (10): MaxSessionsPerOwner, MaxSessionsPerDelegate, MaxAllowedPallets, MaxSessionDuration, SessionEpochLength, CircuitBreakerPeriod, CircuitBreakerMaxTxs, CircuitBreakerMaxSpend, MaxSessionRotationsPerHour, BlocksPerHour

## AgentWallet (index 95)

- Storage (7): Wallets, WalletCount, TotalWallets, WalletFunds, SponsoredSettlements, ConsumedSponsoredPayments, RevokedSponsoredPayments
- Calls (9): create_wallet, fund_wallet, agent_transfer, owner_withdraw, deactivate_wallet, reactivate_wallet, settle_sponsored_payment, revoke_sponsored_payment, prune_sponsored_payment
- Events (10): WalletCreated, WalletFunded, AgentTransfer, OwnerWithdraw, WalletDeactivated, WalletReactivated, EpochReset, SponsoredPaymentSettled, SponsoredPaymentRevoked, SponsoredPaymentRecordPruned
- Errors (25): WalletAlreadyExists, WalletNotFound, WalletInactive, PerTxLimitExceeded, DailyCapExceeded, DestinationNotAllowed, NotOwner, NotAgent, TooManyDestinations, TooManyWallets, InsufficientBalance, SessionCapExceeded, DestinationNotApprovedComputeSink, WrongPaymentDomain, WrongNetwork, UnsupportedAsset, WrongFacilitator, AuthorizationNotYetValid, AuthorizationExpired, InvalidValidityWindow, InvalidAuthorizationSignature, PaymentAlreadySettled, PaymentRevoked, PaymentStateNotPrunable, SelfFunding
- Constants (3): MaxAllowedDestinations, EpochLength, MaxWalletsPerOwner

## Validators (index 96)

- Storage (42): MinimumValidatorStake, CurrentEpoch, ValueCoupledStakeFloor, Validators, ScoreSamples, ActiveValidators, ActiveStakes, InferenceFeeStatus, InferenceFeesActivated, InferenceFeeGlobal, InferenceFeeSeats, InferenceFeePositions, InferenceFeeCredits, InferenceFeeRoster, InferenceFeeExcludedRoster, InferenceFeeGeneration, InferenceFeeInitializationGeneration, InferenceFeeInitializationCursor, InferenceFeeInitializationPlan, InferenceFeeInitializationRoster, InferenceFeeFailure, LastVerifiedWork, ValidatorQueue, SlashingHistory, Blacklist, TotalSlashed, TotalBurned, Delegations, UnbondingDelegations, TotalDelegatedStake, Jailed, LastRotationBlock, NextSponsorPositionId, LegacyOverlapPositions, LegacyOverlapCount, SponsorOverlapScanned, SponsorOverlapScanCursor, SponsorPositions, SponsorPositionsBySponsor, SponsorPositionsByValidator, SponsoredStakeByValidator, LedgerBackfill
- Calls (22): register, deregister, update_performance, slash, force_set_minimum_stake, rotate, eject_validator, delegate, undelegate, withdraw_unbonded, claim_rewards, set_commission, jail, un_jail, rejoin, set_value_coupled_floor, sponsor_validator, sponsor_unbond, sponsor_withdraw, sponsor_register_validator, sponsor_top_up, claim_inference_fees
- Events (28): ValidatorRegistered, ValidatorDeregistered, MinimumStakeUpdated, ValidatorSlashed, ValidatorBlacklisted, PerformanceUpdated, RotationExecuted, EmergencyOverride, ValueCoupledFloorSet, Delegated, Undelegating, RewardsClaimed, Withdrawn, CommissionUpdated, ValidatorJailed, ValidatorKicked, ValidatorUnjailed, ConsensusRewardDistributed, SponsorPositionCreated, SponsorUnbondingStarted, SponsorRefunded, SponsorStakeSlashed, SlashingLossBuckets, CandidatePromotionDeferred, SponsorPositionToppedUp, InferenceFeesClaimed, InferenceFeeAccountingReady, InferenceFeeAccountingFault
- Errors (38): AlreadyRegistered, NotRegistered, Blacklisted, InsufficientSelfStake, InsufficientStake, InsufficientSelfStakeRatio, MaxSlotsExceeded, NoValidators, QueueFull, InvalidScore, NotAValidator, NoContributions, AlreadyJailed, NotJailed, StillJailed, KickedMustRejoin, NotKicked, DowntimeTooShort, InsufficientTopUp, SelfStakeRatioBreached, InvalidSponsorAmount, SponsorPositionNotFound, NotSponsor, InvalidSponsorPositionStatus, SponsorUnlockNotFinalized, TooManySponsorPositions, ActiveSetFull, MinimumActiveValidators, SponsoredSelfStakeDisabled, StaleSponsorPositions, SponsorIsSlashProceedsAccount, SponsorStakeOverlap, WithdrawExceedsFrozenStake, InferenceFeesUnavailable, InferenceFeeState, InferenceFeeOwner, NoInferenceFeeCredit, RewardsDisabled
- Constants (25): InferenceFeeInitializationBatch, InitialMinimumStake, GrowthNumerator, GrowthDenominator, BlocksPerYear, MaxSlotsPerEntity, MinSelfStakeRatio, MaxDelegators, RotationIntervalBlocks, ValidatorsToEject, ValidatorsToPromote, ActiveSetCap, MinActiveValidators, RotationChurnPercent, MinScoredSamples, EjectionCooldownBlocks, ScoreDecayPerRotation, MinDelegation, UnbondingPeriodBlocks, WorkRecencyWindow, JailDowntimeBlocks, MinJailBlocks, ExtendedDowntimeBlocks, ExtendedDowntimeSlash, SponsoredSelfStake

## MinerStaking (index 97)

- Storage (19): Miners, RetiredMiners, Delegators, DelegatorStakeMap, UnbondingRequests, TotalMiners, TotalStake, MinerBusyCount, BlacklistedHardwareIds, NextSponsorPositionId, LegacyOverlapPositions, LegacyOverlapCount, SponsorOverlapScanned, SponsorOverlapScanCursor, SponsorPositions, SponsorPositionsBySponsor, SponsorPositionsByMiner, SponsoredStakeByMiner, LedgerBackfill
- Calls (15): register_miner, deregister_miner, delegate, unbond, claim_unbonded, set_commission, set_miner_status, distribute_rewards, top_up_self_stake, sponsor_miner, sponsor_unbond, sponsor_withdraw, retire_miner, sponsor_register_miner, sponsor_top_up
- Events (17): MinerRegistered, MinerDeregistered, DelegatorStaked, DelegatorUnstaked, UnbondingCompleted, MinerRewarded, CommissionUpdated, MinerStatusUpdated, SelfStakeToppedUp, HardwareBlacklisted, SponsorPositionCreated, SponsorUnbondingStarted, SponsorRefunded, SponsorStakeSlashed, DelegatorStakeSlashed, MinerRetired, SponsorPositionToppedUp
- Errors (27): AlreadyMiner, NotMiner, InsufficientSelfStake, MaxDelegatorsReached, NoStakeToUnbond, UnbondingPeriodNotElapsed, InvalidCommissionRate, MinerNotActive, NoUnbondingToClaim, UnbondBlockedByActiveUsage, InsufficientCapacityStake, HardwareBlacklisted, InvalidSponsorAmount, SponsorPositionNotFound, NotSponsor, InvalidSponsorPositionStatus, SponsorUnlockNotFinalized, TooManySponsorPositions, AlreadyRetired, MinerRetired, RetirementNotDrained, SponsoredSelfStakeDisabled, SponsorIsSlashProceedsAccount, SponsorStakeOverlap, StaleSponsorPositions, ClaimExceedsFrozenStake, RewardsDisabled
- Constants (6): MinMinerSelfStake, MaxDelegatorsPerMiner, CapacityStakePerGflop, RevocationLatencyBlocks, SurgeStakeMultiplierPpm, SponsoredSelfStake

## MinerSlashing (index 100)

- Storage (5): Blacklist, SlashingHistory, StrikeRecords, TotalMinersSlashed, TotalBurned
- Calls (6): slash_proof_forgery, slash_tee_failure, slash_double_spending, report_invalid_proof, emergency_slash, unblacklist
- Events (6): MinerSlashed, MinerBlacklisted, InvalidProofWarning, DelegatorsSlashed, SlashBurned, SlashLossBuckets
- Errors (3): AlreadyBlacklisted, NotMiner, NotSlashable

## DelegationCap (index 98)

- Storage (2): TotalDelegatedStake, ValidatorCount
- Calls (3): register_validator, deregister_validator, update_cap
- Events (4): NominationRejected, CapUpdated, ValidatorRegistered, ValidatorRemoved
- Errors (3): DelegationCapExceeded, ValidatorNoSelfStake, NotAValidator
- Constants (1): MaxDelegationMultiplier

## EmergencyOverride (index 99)

- Storage (5): PendingOverrideStorage, LastOverrideBlock, TotalOverrides, TotalExecuted, TotalCancelled
- Calls (3): queue_override, execute_override, cancel_override
- Events (3): OverrideQueued, OverrideExecuted, OverrideCancelled
- Errors (8): OverrideAlreadyPending, NoOverridePending, TimelockNotElapsed, CooldownNotElapsed, CannotOverrideSelf, ReasonTooLong, CallTooLarge, CallDecodeFailed
- Constants (4): TimelockBlocks, CooldownBlocks, MaxReasonLength, MaxCallSize

## ModelRegistry (index 101)

- Storage (29): Models, ModelWorkloadClasses, ModelCount, MarketStates, CurrentEpoch, ModelStats, ModelsByTaskType, ModelsByMiner, ModelLicenses, ModelVersions, PendingBenchmarks, MeasuredRoots, WeightMleCommitments, ModelMeteringBands, ModelArchHashes, EnforceMeasuredRoot, ModelWeightsRef, ModelWeightSegments, WeightHolds, ModelMirrors, AllowedDecodePolicies, AdmissionRequirements, Qualifications, QualificationProfiles, QualificationCustody, QualificationCheckers, QualificationOptIns, QualificationAssignments, QualificationApprovals
- Calls (38): register_model, approve_model, deprecate_model, revoke_model, submit_benchmarks, verify_benchmarks, register_miner, update_miner_availability, unregister_miner, update_model_metrics, set_model_price, set_model_weights_ref, set_measured_root, remove_measured_root, set_measured_root_enforcement, set_weight_mle_commitment, set_allowed_decode_policies, clear_allowed_decode_policies, set_model_workload_class, set_tokens_per_byte_band_ppm, set_model_arch_hash, set_model_mirrors, set_model_admission_requirements, set_qualification_profile, set_qualification_custody, set_qualification_checker, qualification_opt_in, request_qualification, accept_qualification, ack_qualification, submit_qualification_result, finish_qualification, cancel_qualification, expire_qualification, release_qualification_pins, set_model_weight_segments, renew_weight_hold, release_weight_hold
- Events (38): ModelRegistered, ModelVerified, ModelDeprecated, ModelRevoked, BenchmarkVerified, BenchmarkExpired, MinerRegistered, MinerAvailabilityUpdated, MinerUnregistered, MarketStateUpdated, PricingUpdated, StatisticsUpdated, VersionRegistered, VersionDeprecated, MeasuredRootSet, MeasuredRootRemoved, MeasuredRootEnforcementSet, WeightMleCommitmentSet, ModelWeightsRefSet, AllowedDecodePoliciesSet, AllowedDecodePoliciesCleared, ModelWorkloadClassSet, MeteringBandSet, ModelArchHashSet, ModelMirrorsSet, RegistrarAction, ModelAdmissionRequirementsSet, QualificationRequested, QualificationAdvanced, QualificationSettled, QualificationPinsReleased, QualificationProfileSet, QualificationCustodySet, QualificationCheckerSet, QualificationOptIn, ModelWeightSegmentsSet, WeightHoldRenewed, WeightHoldReleased
- Errors (59): ModelAlreadyRegistered, ModelNotFound, NotLeasedRetention, TooManyModels, TooManyBenchmarks, TooManyMinersPerModel, BenchmarkExpired, BenchmarkVerificationFailed, NotAuthorized, ModelNotVerified, ModelNotActive, MinerAlreadyRegistered, MinerNotFound, InvalidBenchmarkScore, InvalidMarketFactor, PriceTooLow, NoMinersAvailable, LicenseNotFound, MinerNotAuthorized, VersionNotFound, VersionAlreadyDeprecated, UriTooLong, NameTooLong, MeasuredRootMismatch, MeasuredRootRequired, PrecisionNotSupported, TooManyDecodePolicies, DecodePolicyNotAllowed, MeteringBandExceedsCeiling, RegistrarApproverMismatch, RegistrarSelfApproval, AdmissionMeasuredRootRequired, AdmissionArchHashRequired, EmptyDecodePolicies, AdmissionWeightsRefRequired, AdmissionRequirementsMissing, InvalidWeightsSize, AdmissionWeightsUnavailable, AdmissionHybridProfileRequired, QualificationMissing, QualificationIdentity, QualificationProfileUnavailable, QualificationIndependence, QualificationBudget, QualificationState, QualificationDeadline, QualificationNotPassed, QualificationEvidence, QualificationMinerUnavailable, ModelWeightsRefLocked, ModelAdmissionLocked, WeightsLayoutConflict, EmptyWeightSegments, InvalidWeightSegmentSize, DuplicateWeightSegment, QualificationSegmentedUnsupported, WeightHoldInactive, WeightHoldStale, WeightHoldInUse

## ModelRegistrars (index 109)

- Storage (2): Members, Prime
- Calls (7): add_member, remove_member, swap_member, reset_members, change_key, set_prime, clear_prime
- Events (6): MemberAdded, MemberRemoved, MembersSwapped, MembersReset, KeyChanged, Dummy
- Errors (3): AlreadyMember, NotMember, TooManyMembers

## CalibrationOracles (index 110)

- Storage (2): Members, Prime
- Calls (7): add_member, remove_member, swap_member, reset_members, change_key, set_prime, clear_prime
- Events (6): MemberAdded, MemberRemoved, MembersSwapped, MembersReset, KeyChanged, Dummy
- Errors (3): AlreadyMember, NotMember, TooManyMembers

## DaRegistry (index 102)

- Storage (24): Blobs, Audits, AuditProfiles, PendingAudits, MissedAudits, PendingMissedAudits, RepairHealth, RepairCoverage, PendingRepairs, ProviderLoad, Endpoints, CustodyEnrollment, CustodyRequired, CustodyConfirmations, CustodyGeneration, TotalBlobs, TotalBytesStored, TotalDepositsHeld, DepositPerByteValue, ReplicationFactorValue, TotalAuditsIssued, TotalAuditsPassed, TotalAuditsMissed, TotalAuditSlashesEnacted
- Calls (16): register_blob, issue_audit, submit_audit_response, prune_blob, reassign_blob, top_up_lease, poke_lease, reactivate_blob, withdraw_lease, set_deposit_per_byte, announce_endpoint, clear_endpoint, set_replication_factor, submit_audit_attest_claim, confirm_custody, set_custody_enrollment
- Events (23): BlobRegistered, AuditIssued, AuditPassed, AuditAttestClaimAccepted, AuditMissed, AuditSlashEnacted, BlobPruned, BlobReassigned, RepairAssigned, BlobUnrecoverable, LeaseExtended, LeaseWithdrawn, LeaseDepositRefunded, LeaseExpiryWarning, LeasePruned, LeaseExpiredButPinned, BlobReactivated, DepositPerByteSet, ReplicationFactorSet, EndpointAnnounced, EndpointCleared, CustodyConfirmed, CustodyEnrollmentSet
- Errors (31): AlreadyRegistered, ZeroSize, InsufficientValidators, TooManyReplicas, UnknownBlob, AuditAlreadyExists, UnknownAudit, NotAssignedProvider, AuditExpired, RetrievalFailed, AuditProfileNotPinned, InvalidAuditAttestClaim, AuditClaimSubjectMismatch, InvalidAuditVerdict, NotExpired, TooManyPendingAudits, DepositFailed, DepositPerByteZero, InvalidReplicationFactor, DepositPerByteStepTooLarge, NotPublisher, NotLeased, BadLeaseTerm, LeaseNotExpired, BlobPinned, LeaseExpired, BadEndpoint, EndpointDepositFailed, UnknownEndpoint, CustodyNotRequired, CustodyNotConfirmed
- Constants (15): DaAuditProfile, ReplicationFactor, MaxReplicas, EphemeralRetention, AuditDeadline, MaxPendingAudits, MaxAuditsPerBlock, DepositPerByte, LeaseTermUnit, DefaultLeaseTerm, LeaseExpiryWarning, LeaseGracePeriod, MaxEndpointBytes, EndpointDeposit, CustodyWindow

## Assets (index 150)

- Storage (6): Asset, Account, Approvals, Metadata, Reserves, NextAssetId
- Events (32): Created, Issued, Transferred, Burned, TeamChanged, OwnerChanged, Frozen, Thawed, AssetFrozen, AssetThawed, AccountsDestroyed, ApprovalsDestroyed, DestructionStarted, Destroyed, ForceCreated, MetadataSet, MetadataCleared, ApprovedTransfer, ApprovalCancelled, TransferredApproved, AssetStatusChanged, AssetMinBalanceChanged, Touched, Blocked, Deposited, Withdrawn, ReservesUpdated, ReservesRemoved, IssuedCredit, BurnedCredit, IssuedDebt, BurnedDebt
- Errors (24): BalanceLow, NoAccount, NoPermission, Unknown, Frozen, InUse, BadWitness, MinBalanceZero, UnavailableConsumer, BadMetadata, Unapproved, WouldDie, AlreadyExists, NoDeposit, WouldBurn, LiveAsset, AssetNotLive, IncorrectStatus, NotFrozen, CallbackFailed, BadAssetId, ContainsFreezes, ContainsHolds, TooManyReserves
- Constants (7): RemoveItemsLimit, AssetDeposit, AssetAccountDeposit, MetadataDepositBase, MetadataDepositPerByte, ApprovalDeposit, StringLimit

## Holder (index 151)

- Storage (2): Holds, BalancesOnHold
- Events (3): Held, Released, Burned
- Errors (1): TooManyHolds

## Ledger (index 152)

- Storage (7): Instruments, CounterForInstruments, MinerUnlocks, Credits, CounterForCredits, Holds, CounterForHolds
- Calls (1): transfer
- Events (7): Defined, Credited, Transferred, Reserved, Increased, Exited, Issued
- Errors (15): InvalidDefinition, UnknownInstrument, AlreadyDefined, MinerUnlockMismatch, Capacity, ZeroUnits, InvalidEvidence, Replayed, Arithmetic, InvalidObligation, HoldAlreadyUsed, UnknownHold, HoldNotOpen, InconsistentHold, InexactBackend
- Constants (3): MaxInstruments, MaxCredits, MaxHolds

## Campaign (index 153)

- Storage (2): Campaign, ObservedTime
- Calls (2): activate, stop
- Events (3): Activated, Stopped, Expired
- Errors (9): Unconfigured, InvalidDeployment, AlreadyEnabled, NotActive, TimeUnavailable, TimeOverflow, BindingMismatch, OutsideWindow, UnsupportedStorage

## RetainedBootstrap (index 154)

- Storage (2): Configuration, BootstrappedAt
- Calls (1): bootstrap
- Events (1): ValuelessBootstrapped
- Errors (6): UnsupportedStorage, AlreadyBootstrapped, CampaignNotFresh, InvalidConfiguration, InvalidGenesis, Unconfigured

## RetainedMint (index 156)

- Storage (3): Cutoff, Pending, CounterForPending
- Events (1): VoucherMintSkipped
- Errors (3): Capacity, Overflow, UnknownInstrument

## ComputeChannel (index 103)

- Storage (69): Channels, FcuServiceProfiles, FcuServiceQualifications, FcuServiceProfileStatus, FcuBlockTimestamp, ForwardOfferEconomics, ForwardBidEconomics, ForwardEconomics, ForwardListings, ForwardListingNonce, ChannelAuthoredOpenedAt, Disputes, ToplocModelTolerance, ToplocModelBandConstants, SettlementClasses, SettlementTariffPay, ChannelPricePerGn, LegacySpotRateEligibilityEnabled, LegacyTariffEligibilityEnabled, SettlementTariffInitialized, SettledTurns, SettledTurnIndices, ToplocMismatchProfiles, ChannelAssuranceClass, ChannelToplocEvidence, SessionEvidenceRegistrations, ToplocEscalations, FailedAcks, UsedOfferNonces, FailedOfferOpens, FcuEmpiricalParameters, FcuMassSlashPaused, FcuPrimaryAdmissionsPaused, ForwardBidSeals, ForwardBidEpochEntropy, FundedForwardOffers, ForwardPositions, ForwardChannelsByMiner, ForwardHolderUnits, ForwardHolderCount, ForwardDistributions, ForwardDraws, ForwardActiveUnits, ForwardHolderActiveUnits, ForwardDrawCount, ForwardBids, ForwardBidClaims, UsedForwardBidNonces, TotalEscrowReserved, TotalMinerPaid, TotalBurned, TotalRefunded, TotalGnCredited, TotalForwardBondLocked, TotalForwardBondReleased, TotalForwardBondSlashed, TotalAuditEarmarked, TotalAuditPaid, AuditClaimed, ActiveReservationCount, ChannelCalibrationSnapshots, MinerCapacityReservationRate, MinerCapacityReservations, AggregatedCapacityReservations, ChannelModelArch, ChannelDecodePolicies, ChannelWireProfiles, ChannelFeeProfiles, ChallengeWindowExtensions
- Calls (53): open_channel, top_up_escrow, settle, force_settle, finalize, timeout, open_dispute, respond_dispute, resolve_timeout_dispute, force_open, force_ack, expire_force_open, set_toploc_model_tolerance, report_toploc_mismatch, report_toploc_mismatch_claim, certificate_settle, set_toploc_model_band_constants, open_bisection_dispute, respond_bisection, challenge_bisection, resolve_unrecoverable_transcript, submit_toploc_evidence, resolve_toploc_escalation, expire_toploc_escalation, claim_audit_fee, open_channel_with_offer, fund_forward_offer, cancel_funded_forward_offer, claim_forward_availability, release_forward_bond, assign_forward_channel, transfer_forward_units, claim_forward_distribution, open_forward_draw, close_forward_draw, post_forward_bid, commit_forward_bid_claim, seal_forward_bid_claims, reveal_forward_bid_claim, clear_forward_bid, cancel_forward_bid, register_session_evidence, set_fcu_empirical_params, set_fcu_mass_slash_paused, list_forward_units, fill_forward_listing, cancel_forward_listing, set_fcu_primary_admissions_paused, register_fcu_service_profile, set_fcu_service_profile_status, set_capacity_reservation_rate, drop_capacity_reservation, open_channel_with_profiled_offer
- Events (64): ChannelOpened, OfferAccepted, OfferOpenFailed, ForwardOfferFunded, ForwardOfferCancelled, ForwardChannelOpened, ForwardAvailabilityClaimed, ForwardBondReleased, ForwardAssigned, ForwardUnitsTransferred, ForwardDistributionClaimed, ForwardDrawOpened, ForwardDrawClosed, ForwardBidPosted, ForwardBidClaimCommitted, ForwardBidClaimsSealed, ForwardBidClaimRevealed, ForwardBidCleared, ForwardBidCancelled, ForwardSettled, ForceOpenRequested, ForceOpenExpired, EscrowToppedUp, Settled, SettlementPosted, TimedOutRefunded, DisputeOpened, BisectionOpened, BisectionResponded, BisectionChallenged, DisputeDismissed, FraudUpheld, ToplocModelToleranceSet, ToplocModelBandConstantsSet, ToplocFraudUpheld, ToplocEscalationRequested, ToplocEscalationOpened, ToplocEscalationCleared, ToplocEscalationTimedOut, CertificateSettled, CalibrationSnapshotted, ToplocAttestClaimAccepted, ChallengeWindowExtended, DegradedRefunded, UnrecoverableTranscriptVoided, AssuranceClassPinned, ToplocEvidenceSubmitted, AuditDataForfeited, AuditFeeEarmarked, AuditFeeClaimed, SessionEvidenceRegistered, FcuEmpiricalParamsSet, FcuMassSlashPauseSet, ForwardBidRegistrationSealed, ForwardUnitsListed, ForwardUnitsSold, ForwardListingCancelled, FcuPrimaryAdmissionsPauseSet, FcuServiceProfileRegistered, FcuServiceProfileStatusSet, CapacityReservationRateSet, CapacityReservationDropped, ChannelFeeProfilePinned, ValidatorFeeAccrued
- Errors (144): RequiredToplocEvidenceMissing, ToplocEvidenceChannelNotOpen, ZeroToplocCommitment, ToplocEscalationOpen, NoToplocEscalation, ToplocEscalationNotExpired, ChannelExists, ChannelNotFound, ZeroEscrow, TooManyActiveReservations, NotAParty, BadState, MeasuredRootMismatch, MeasuredRootRejected, BadReceiptSignature, AggregateGnMismatch, DuplicateVerifiedTurn, VerifiedTurnOutOfBounds, TooManySettlementTurns, MerklePathTooLong, SlaMaxTurnsTooLarge, VerifiedWorkOverflow, VerifiedWorkExceedsEscrow, TariffExceedsEscrow, TariffRegression, RefundPenaltyOverflow, BadEnclaveSignature, UnsupportedLeafVersion, LeafFieldsInconsistent, LeafNotInRoot, WindowNotElapsed, WindowElapsed, DisputeExists, DisputeNotFound, WrongTurnResponded, BisectionNotAtLeaf, BisectionNotAwaitingResponse, BisectionNotAwaitingChallenge, BisectionBadChildRoots, BisectionBadTurnCount, BisectionRoundCap, SessionNotExpired, GnRegression, TranscriptUnavailable, TranscriptNotUnrecoverable, ModelWeightsLeaseExpired, NotPendingAck, AckWindowElapsed, AckWindowNotElapsed, NotNamedMiner, OfferExpired, OfferNotExpired, OfferNonceUsed, BadOfferSignature, BadOfferAcceptanceSignature, OfferEscrowBelowMinimum, FcuNotActivated, InvalidForwardTerms, ForwardOfferNotFunded, ForwardOfferFundingMismatch, ForwardNotStarted, ForwardWindowNotElapsed, ForwardDeliveryOutOfBounds, NoForwardAvailabilityAccrued, FcuSlashPaused, TooManyForwardChannels, ForwardArithmeticOverflow, ForwardAssignmentLockedPrincipal, ForwardLotTooSmall, TooManyForwardHolders, ForwardHolderHasActiveDraw, ForwardHolderNotFound, ForwardDrawUnavailable, TooManyForwardDraws, ForwardBidExists, ForwardBidBadPhase, ForwardBidClaimInvalid, ForwardBidClaimantSetInvalid, ForwardBidEntropyUnavailable, FinalitySafeMode, ToplocToleranceNotCalibrated, ToplocBandUnavailable, ToplocEvidenceMismatch, ToplocEvidenceChannelMismatch, ToplocVerifierAccepted, ValidatorNotActive, InvalidValidatorSignature, ToplocQuorumNotMet, NotPremiumChannel, PremiumRequiresInt8Exact, PremiumRequiresWeightCommitment, PremiumPriceFloorNotMet, CertificateRejected, BookkeepingRejected, BookkeepingRequired, MeteringRejected, MeteringRequired, CalibrationUnavailable, SettlementExceedsCalibrationCap, ToplocProfileNotPinned, InvalidToplocAttestClaim, ToplocClaimSubjectMismatch, InvalidToplocVerdict, AttestationStale, DegradedWindowExtensionCapped, DecodePolicyRejected, DecodePolicyHashMismatch, NoDisputeStanding, MissingAuditEvidence, AuditAlreadyClaimed, AuditPoolInsufficient, DisputeTurnNotSettled, SettlementTariffMissing, MinerRetired, SessionEvidenceTooLarge, SessionEvidenceConflict, ForwardStateUpgradeRequired, ForwardListingLocked, ForwardListingUnavailable, ForwardSalePriceExceeded, FcuEconomicSnapshotMissing, FcuObligationsOutstanding, FcuPrimaryAdmissionsPaused, FcuInvalidServiceProfile, FcuInvalidQualification, FcuServiceProfileUnknown, FcuQualificationUnknown, FcuQualificationConflict, FcuServiceProfileUnavailable, FcuInvalidServiceWindow, FcuTimestampUnavailable, FcuNativeIntegrationRequired, MinerCapacityFullyReserved, TooManyCapacityReservations, ZeroCapacityReservationRate, UnconsentedSessionTooLong, EscrowBelowCapacityFloor, AuditAuthorizationUnavailable, ValidatorFeeCreditsUnavailable, UnknownFeeProfile, FeeProfileRequired, InvalidInferenceFeeSplit, ChannelPriceMissing, ZeroChannelPrice
- Constants (40): PalletId, MaxForwardChannelsPerMiner, MaxCapacityReservationsPerMiner, MaxUnconsentedSessionBlocks, UnconsentedReservationTariff, MaxForwardHolders, MaxForwardDraws, ForwardBidCommitWindow, ForwardBidRevealWindow, MaxForwardBidClaimants, MinCertificatePremiumPpm, SampledAuditAlphaPpm, SampledAuditCheckpointTurns, MaxSessionActivationBytes, FinalityLagWarn, FinalityFreezeThreshold, MaxFinalityStall, DaRetention, DisputeWindow, ChallengerBond, DisputeResponseWindow, RefundPenalty, AuditForfeitSlashPpm, AuditFeeSplitPpm, InferenceFeeMinerSharePpt, InferenceFeeValidatorSharePpt, AuditFeePerTurn, AckWindow, MaxActiveReservationsBase, EscrowPerReservationSlot, MinForceOpenEscrowForFailedAck, SoftTierSpotCheckRatePpm, ValidatorAttestationThreshold, ToplocMismatchProfile, ToplocEscalationWindow, MaxSettlementTurns, MaxMerklePathLen, BasePerTurn, CTurnFixed, SessionEvidenceInclusionFeeCap

## MeteringVerifier (index 107)

- Storage (9): GuestImageId, GuestPinEpoch, CertPinEpoch, HybridProfiles, HybridCerts, HybridCertEpoch, HybridChannelCerts, HybridSessionCerts, VerifiedCerts
- Calls (7): set_guest_image_id, clear_guest_image_id, submit_metering_cert, prune_stale_cert, set_hybrid_profile, submit_hybrid_cert, prune_stale_hybrid_cert
- Events (6): GuestImageIdSet, GuestImageIdCleared, MeteringCertVerified, StaleCertPruned, HybridProfileSet, HybridCertVerified
- Errors (9): NoImageIdPinned, ReceiptVerificationFailed, ReceiptTooLarge, CertNotFound, CertNotStale, PinEpochExhausted, HybridProfileNotApproved, UnsupportedHybridVersion, HybridSessionIneligible
- Constants (1): MaxReceiptLen

## Aleph (index 104)

- Storage (4): PendingCommitteeSeed, CurrentCommittee, AuthorityKeys, LastFinalized
- Calls (3): force_rotate, report_finalized, note_finalized
- Events (3): CommitteeRotated, FinalizedReported, CommitteeSeedFallback
- Constants (4): MaxCommittee, EpochBlocks, CommitteeSeedLookaheadBlocks, CommitteeSeedWindowBlocks

## EmergencyPause (index 105)

- Storage (3): PausedPallets, GlobalPause, PausedCount
- Calls (4): emergency_pause, emergency_resume, emergency_pause_all, emergency_resume_all
- Events (6): PalletPaused, PalletResumed, PauseExpired, GlobalPauseActivated, GlobalPauseDeactivated, GlobalPauseExpired
- Errors (8): TooManyPausedPallets, NotPaused, EmptyPalletList, DurationTooLong, ReasonTooLong, PalletNameTooLong, Paused, ProtectedPallet
- Constants (5): DefaultPauseDuration, MaxPauseDuration, MaxPausedPallets, MaxPalletNameLen, MaxReasonLength

## AgentIdentity (index 106)

- Storage (8): Agents, AgentsByOwner, AgentsByCapability, DidToAgent, AgentCount, NextAgentId, GlobalStats, AgentLicenses
- Calls (13): register_agent, update_agent, deposit_stake, withdraw_stake, record_reputation, record_tee_verification, set_license, add_authorized_user, verify_agent, revoke_agent, pause_agent, resume_agent, report_task_completion
- Events (12): AgentRegistered, AgentUpdated, AgentStatusChanged, AgentVerified, AgentRevoked, StakeDeposited, StakeWithdrawn, ReputationEvent, TeeVerified, LicenseSet, CapabilityUpdated, TaskCompleted
- Errors (19): AgentAlreadyRegistered, AgentNotFound, TooManyAgents, NotAuthorized, AgentNotActive, AgentNotPending, InsufficientStake, InvalidReputationEvent, TooManyCapabilities, TooManyEndpoints, TooManyMetadata, TooManyVerifications, AgentAlreadyRevoked, InvalidDID, InvalidVerifier, NameTooLong, UriTooLong, LicenseNotFound, NotAuthorizedForAgent

## CommonVerifiers (index 160)


## SettlementGroth16Pallet (index 161)

- Storage (3): Disabled, Vks, Tickets
- Calls (4): submit_proof, register_vk, disable, unregister_vk
- Events (3): VkRegistered, VkUnregistered, ProofVerified
- Errors (8): InvalidInput, InvalidProofData, VerifyError, InvalidVerificationKey, VerificationKeyNotFound, DisabledVerifier, VerificationKeyAlreadyRegistered, UnsupportedVersion

## SettlementRisc0Pallet (index 162)

- Storage (3): Disabled, Vks, Tickets
- Calls (4): submit_proof, register_vk, disable, unregister_vk
- Events (3): VkRegistered, VkUnregistered, ProofVerified
- Errors (8): InvalidInput, InvalidProofData, VerifyError, InvalidVerificationKey, VerificationKeyNotFound, DisabledVerifier, VerificationKeyAlreadyRegistered, UnsupportedVersion

## SettlementUltraplonkPallet (index 163)

- Storage (3): Disabled, Vks, Tickets
- Calls (4): submit_proof, register_vk, disable, unregister_vk
- Events (3): VkRegistered, VkUnregistered, ProofVerified
- Errors (8): InvalidInput, InvalidProofData, VerifyError, InvalidVerificationKey, VerificationKeyNotFound, DisabledVerifier, VerificationKeyAlreadyRegistered, UnsupportedVersion

## SettlementPlonky2Pallet (index 165)

- Storage (3): Disabled, Vks, Tickets
- Calls (4): submit_proof, register_vk, disable, unregister_vk
- Events (3): VkRegistered, VkUnregistered, ProofVerified
- Errors (8): InvalidInput, InvalidProofData, VerifyError, InvalidVerificationKey, VerificationKeyNotFound, DisabledVerifier, VerificationKeyAlreadyRegistered, UnsupportedVersion

## SettlementFFlonkPallet (index 166)

- Storage (3): Disabled, Vks, Tickets
- Calls (4): submit_proof, register_vk, disable, unregister_vk
- Events (3): VkRegistered, VkUnregistered, ProofVerified
- Errors (8): InvalidInput, InvalidProofData, VerifyError, InvalidVerificationKey, VerificationKeyNotFound, DisabledVerifier, VerificationKeyAlreadyRegistered, UnsupportedVersion

## SettlementSp1Pallet (index 167)

- Storage (3): Disabled, Vks, Tickets
- Calls (4): submit_proof, register_vk, disable, unregister_vk
- Events (3): VkRegistered, VkUnregistered, ProofVerified
- Errors (8): InvalidInput, InvalidProofData, VerifyError, InvalidVerificationKey, VerificationKeyNotFound, DisabledVerifier, VerificationKeyAlreadyRegistered, UnsupportedVersion

## SettlementUltrahonkPallet (index 168)

- Storage (3): Disabled, Vks, Tickets
- Calls (4): submit_proof, register_vk, disable, unregister_vk
- Events (3): VkRegistered, VkUnregistered, ProofVerified
- Errors (8): InvalidInput, InvalidProofData, VerifyError, InvalidVerificationKey, VerificationKeyNotFound, DisabledVerifier, VerificationKeyAlreadyRegistered, UnsupportedVersion

## SettlementEzklPallet (index 169)

- Storage (3): Disabled, Vks, Tickets
- Calls (4): submit_proof, register_vk, disable, unregister_vk
- Events (3): VkRegistered, VkUnregistered, ProofVerified
- Errors (8): InvalidInput, InvalidProofData, VerifyError, InvalidVerificationKey, VerificationKeyNotFound, DisabledVerifier, VerificationKeyAlreadyRegistered, UnsupportedVersion

## SettlementTeePallet (index 170)

- Storage (3): Disabled, Vks, Tickets
- Calls (4): submit_proof, register_vk, disable, unregister_vk
- Events (3): VkRegistered, VkUnregistered, ProofVerified
- Errors (8): InvalidInput, InvalidProofData, VerifyError, InvalidVerificationKey, VerificationKeyNotFound, DisabledVerifier, VerificationKeyAlreadyRegistered, UnsupportedVersion

