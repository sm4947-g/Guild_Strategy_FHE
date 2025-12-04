pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";


contract GuildStrategyFHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    error NotOwner();
    error NotProvider();
    error Paused();
    error CooldownActive();
    error BatchClosed();
    error InvalidBatch();
    error ReplayDetected();
    error StateMismatch();
    error InvalidProof();
    error NotInitialized();
    error InvalidParameter();

    address public owner;
    mapping(address => bool) public isProvider;
    bool public paused;
    uint256 public cooldownSeconds;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;

    uint256 public currentBatchId;
    mapping(uint256 => bool) public isBatchOpen;
    mapping(uint256 => uint256) public batchMemberCount;
    mapping(uint256 => mapping(uint256 => euint32)) public encryptedMemberId; // batchId => index => euint32
    mapping(uint256 => mapping(uint256 => euint32)) public encryptedStrategyId; // batchId => index => euint32
    mapping(uint256 => mapping(uint256 => euint32)) public encryptedStrategyData; // batchId => index => euint32

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }
    mapping(uint256 => DecryptionContext) public decryptionContexts;

    event OwnershipTransferred(address indexed oldOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event Paused(address indexed account);
    event Unpaused(address indexed account);
    event CooldownSecondsSet(uint256 oldCooldownSeconds, uint256 newCooldownSeconds);
    event BatchOpened(uint256 indexed batchId);
    event BatchClosed(uint256 indexed batchId);
    event MemberStrategySubmitted(address indexed provider, uint256 indexed batchId, uint256 index);
    event DecryptionRequested(uint256 indexed requestId, uint256 indexed batchId);
    event DecryptionCompleted(uint256 indexed requestId, uint256 indexed batchId, uint256 memberCount);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!isProvider[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert Paused();
        _;
    }

    modifier respectCooldown(address _address, mapping(address => uint256) storage _lastTime) {
        if (block.timestamp < _lastTime[_address] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    constructor() {
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
        isProvider[owner] = true;
        emit ProviderAdded(owner);
        cooldownSeconds = 60; // Default cooldown
    }

    function transferOwnership(address newOwner) external onlyOwner {
        address oldOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(oldOwner, newOwner);
    }

    function addProvider(address provider) external onlyOwner {
        if (!isProvider[provider]) {
            isProvider[provider] = true;
            emit ProviderAdded(provider);
        }
    }

    function removeProvider(address provider) external onlyOwner {
        if (isProvider[provider]) {
            isProvider[provider] = false;
            emit ProviderRemoved(provider);
        }
    }

    function pause() external onlyOwner whenNotPaused {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    function setCooldownSeconds(uint256 newCooldownSeconds) external onlyOwner {
        if (newCooldownSeconds == 0) revert InvalidParameter();
        uint256 oldCooldownSeconds = cooldownSeconds;
        cooldownSeconds = newCooldownSeconds;
        emit CooldownSecondsSet(oldCooldownSeconds, newCooldownSeconds);
    }

    function openBatch() external onlyOwner whenNotPaused {
        currentBatchId++;
        isBatchOpen[currentBatchId] = true;
        emit BatchOpened(currentBatchId);
    }

    function closeBatch() external onlyOwner whenNotPaused {
        if (!isBatchOpen[currentBatchId]) revert InvalidBatch();
        isBatchOpen[currentBatchId] = false;
        emit BatchClosed(currentBatchId);
    }

    function submitMemberStrategy(
        euint32 _encryptedMemberId,
        euint32 _encryptedStrategyId,
        euint32 _encryptedStrategyData
    ) external onlyProvider whenNotPaused respectCooldown(msg.sender, lastSubmissionTime) {
        if (!isBatchOpen[currentBatchId]) revert BatchClosed();
        _initIfNeeded(_encryptedMemberId);
        _initIfNeeded(_encryptedStrategyId);
        _initIfNeeded(_encryptedStrategyData);

        uint256 index = batchMemberCount[currentBatchId];
        encryptedMemberId[currentBatchId][index] = _encryptedMemberId;
        encryptedStrategyId[currentBatchId][index] = _encryptedStrategyId;
        encryptedStrategyData[currentBatchId][index] = _encryptedStrategyData;

        batchMemberCount[currentBatchId]++;
        lastSubmissionTime[msg.sender] = block.timestamp;
        emit MemberStrategySubmitted(msg.sender, currentBatchId, index);
    }

    function requestBatchDecryption(uint256 _batchId) external onlyProvider whenNotPaused respectCooldown(msg.sender, lastDecryptionRequestTime) {
        if (_batchId == 0 || _batchId > currentBatchId) revert InvalidBatch();
        if (batchMemberCount[_batchId] == 0) revert InvalidBatch(); // No data to decrypt

        euint32 memory count = FHE.asEuint32(batchMemberCount[_batchId]);
        euint32 memory total = FHE.asEuint32(0);

        for (uint i = 0; i < batchMemberCount[_batchId]; i++) {
            euint32 memory strategyData = encryptedStrategyData[_batchId][i];
            _requireInitialized(strategyData);
            total = total.add(strategyData);
        }
        _requireInitialized(total);

        bytes32[] memory cts = new bytes32[](2);
        cts[0] = count.toBytes32();
        cts[1] = total.toBytes32();
        bytes32 stateHash = _hashCiphertexts(cts);

        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);
        decryptionContexts[requestId] = DecryptionContext({ batchId: _batchId, stateHash: stateHash, processed: false });
        lastDecryptionRequestTime[msg.sender] = block.timestamp;
        emit DecryptionRequested(requestId, _batchId);
    }

    function myCallback(uint256 requestId, bytes memory cleartexts, bytes memory proof) public {
        if (decryptionContexts[requestId].processed) revert ReplayDetected();
        if (cleartexts.length != 8) revert InvalidProof(); // Expecting 2 uints (8 bytes)

        // State Verification
        uint256 _batchId = decryptionContexts[requestId].batchId;
        euint32 memory count = FHE.asEuint32(batchMemberCount[_batchId]);
        euint32 memory total = FHE.asEuint32(0);
        for (uint i = 0; i < batchMemberCount[_batchId]; i++) {
            euint32 memory strategyData = encryptedStrategyData[_batchId][i];
            total = total.add(strategyData);
        }
        bytes32[] memory currentCts = new bytes32[](2);
        currentCts[0] = count.toBytes32();
        currentCts[1] = total.toBytes32();
        bytes32 currentHash = _hashCiphertexts(currentCts);

        if (currentHash != decryptionContexts[requestId].stateHash) {
            revert StateMismatch();
        }

        // Proof Verification
        FHE.checkSignatures(requestId, cleartexts, proof);

        // Decode & Finalize
        uint256 memberCount = uint256(uint32(bytes4(cleartexts)));
        uint256 strategySum = uint256(uint32(bytes4(cleartexts[4:])));

        decryptionContexts[requestId].processed = true;
        emit DecryptionCompleted(requestId, _batchId, memberCount);
    }

    function _hashCiphertexts(bytes32[] memory cts) internal pure returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _initIfNeeded(euint32 x) internal pure {
        if (!x.isInitialized()) revert NotInitialized();
    }

    function _requireInitialized(euint32 x) internal pure {
        if (!x.isInitialized()) revert NotInitialized();
    }
}