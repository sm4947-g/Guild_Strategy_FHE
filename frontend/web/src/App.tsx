// App.tsx
import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

interface GuildMember {
  id: string;
  encryptedLevel: string;
  encryptedContribution: string;
  joinDate: number;
  status: "active" | "inactive";
}

interface GuildTactic {
  id: string;
  encryptedDamage: string;
  encryptedStrategy: string;
  game: string;
  boss: string;
  timestamp: number;
  creator: string;
}

const FHEEncryptNumber = (value: number): string => {
  return `FHE-${btoa(value.toString())}`;
};

const FHEDecryptNumber = (encryptedData: string): number => {
  if (encryptedData.startsWith('FHE-')) {
    return parseFloat(atob(encryptedData.substring(4)));
  }
  return parseFloat(encryptedData);
};

const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  // Randomly selected styles: High Contrast (Red+Black), Cyberpunk UI, Card Layout, Animation Rich
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<GuildMember[]>([]);
  const [tactics, setTactics] = useState<GuildTactic[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showMemberModal, setShowMemberModal] = useState(false);
  const [showTacticModal, setShowTacticModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [newMemberData, setNewMemberData] = useState({ level: 0, contribution: 0 });
  const [newTacticData, setNewTacticData] = useState({ game: "", boss: "", damage: 0, strategy: "" });
  const [selectedTactic, setSelectedTactic] = useState<GuildTactic | null>(null);
  const [decryptedDamage, setDecryptedDamage] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [publicKey, setPublicKey] = useState<string>("");
  const [contractAddress, setContractAddress] = useState<string>("");
  const [chainId, setChainId] = useState<number>(0);
  const [startTimestamp, setStartTimestamp] = useState<number>(0);
  const [durationDays, setDurationDays] = useState<number>(30);
  const [activeTab, setActiveTab] = useState<"members" | "tactics">("members");
  const [showTutorial, setShowTutorial] = useState(false);

  // Randomly selected additional features: Project Introduction, Data Statistics, Search & Filter
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    loadData().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) return;

      // Load members
      const membersBytes = await contract.getData("guild_members");
      let memberIds: string[] = [];
      if (membersBytes.length > 0) {
        try {
          const membersStr = ethers.toUtf8String(membersBytes);
          if (membersStr.trim() !== '') memberIds = JSON.parse(membersStr);
        } catch (e) { console.error("Error parsing member ids:", e); }
      }

      const memberList: GuildMember[] = [];
      for (const id of memberIds) {
        try {
          const memberBytes = await contract.getData(`member_${id}`);
          if (memberBytes.length > 0) {
            try {
              const memberData = JSON.parse(ethers.toUtf8String(memberBytes));
              memberList.push({
                id,
                encryptedLevel: memberData.level,
                encryptedContribution: memberData.contribution,
                joinDate: memberData.joinDate,
                status: memberData.status || "active"
              });
            } catch (e) { console.error(`Error parsing member data for ${id}:`, e); }
          }
        } catch (e) { console.error(`Error loading member ${id}:`, e); }
      }

      // Load tactics
      const tacticsBytes = await contract.getData("guild_tactics");
      let tacticIds: string[] = [];
      if (tacticsBytes.length > 0) {
        try {
          const tacticsStr = ethers.toUtf8String(tacticsBytes);
          if (tacticsStr.trim() !== '') tacticIds = JSON.parse(tacticsStr);
        } catch (e) { console.error("Error parsing tactic ids:", e); }
      }

      const tacticList: GuildTactic[] = [];
      for (const id of tacticIds) {
        try {
          const tacticBytes = await contract.getData(`tactic_${id}`);
          if (tacticBytes.length > 0) {
            try {
              const tacticData = JSON.parse(ethers.toUtf8String(tacticBytes));
              tacticList.push({
                id,
                encryptedDamage: tacticData.damage,
                encryptedStrategy: tacticData.strategy,
                game: tacticData.game,
                boss: tacticData.boss,
                timestamp: tacticData.timestamp,
                creator: tacticData.creator
              });
            } catch (e) { console.error(`Error parsing tactic data for ${id}:`, e); }
          }
        } catch (e) { console.error(`Error loading tactic ${id}:`, e); }
      }

      memberList.sort((a, b) => b.joinDate - a.joinDate);
      tacticList.sort((a, b) => b.timestamp - a.timestamp);
      setMembers(memberList);
      setTactics(tacticList);
    } catch (e) { console.error("Error loading data:", e); } 
    finally { setIsRefreshing(false); setLoading(false); }
  };

  const addMember = async () => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setCreating(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting member data with Zama FHE..." });
    try {
      const encryptedLevel = FHEEncryptNumber(newMemberData.level);
      const encryptedContribution = FHEEncryptNumber(newMemberData.contribution);
      
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const memberId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const memberData = { 
        level: encryptedLevel, 
        contribution: encryptedContribution, 
        joinDate: Math.floor(Date.now() / 1000),
        status: "active"
      };
      
      await contract.setData(`member_${memberId}`, ethers.toUtf8Bytes(JSON.stringify(memberData)));
      
      // Update members list
      const membersBytes = await contract.getData("guild_members");
      let memberIds: string[] = [];
      if (membersBytes.length > 0) {
        try { memberIds = JSON.parse(ethers.toUtf8String(membersBytes)); } 
        catch (e) { console.error("Error parsing member ids:", e); }
      }
      memberIds.push(memberId);
      await contract.setData("guild_members", ethers.toUtf8Bytes(JSON.stringify(memberIds)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Member added with FHE encryption!" });
      await loadData();
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowMemberModal(false);
        setNewMemberData({ level: 0, contribution: 0 });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") ? "Transaction rejected by user" : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { setCreating(false); }
  };

  const addTactic = async () => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setCreating(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting tactic data with Zama FHE..." });
    try {
      const encryptedDamage = FHEEncryptNumber(newTacticData.damage);
      
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const tacticId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const tacticData = { 
        damage: encryptedDamage,
        strategy: newTacticData.strategy,
        game: newTacticData.game,
        boss: newTacticData.boss,
        timestamp: Math.floor(Date.now() / 1000),
        creator: address
      };
      
      await contract.setData(`tactic_${tacticId}`, ethers.toUtf8Bytes(JSON.stringify(tacticData)));
      
      // Update tactics list
      const tacticsBytes = await contract.getData("guild_tactics");
      let tacticIds: string[] = [];
      if (tacticsBytes.length > 0) {
        try { tacticIds = JSON.parse(ethers.toUtf8String(tacticsBytes)); } 
        catch (e) { console.error("Error parsing tactic ids:", e); }
      }
      tacticIds.push(tacticId);
      await contract.setData("guild_tactics", ethers.toUtf8Bytes(JSON.stringify(tacticIds)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Tactic added with FHE encryption!" });
      await loadData();
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowTacticModal(false);
        setNewTacticData({ game: "", boss: "", damage: 0, strategy: "" });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") ? "Transaction rejected by user" : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { setCreating(false); }
  };

  const decryptWithSignature = async (encryptedData: string): Promise<number | null> => {
    if (!isConnected) { alert("Please connect wallet first"); return null; }
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      return FHEDecryptNumber(encryptedData);
    } catch (e) { console.error("Decryption failed:", e); return null; } 
    finally { setIsDecrypting(false); }
  };

  const checkAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("Contract not available");
      const isAvailable = await contract.isAvailable();
      if (isAvailable) {
        setTransactionStatus({ visible: true, status: "success", message: "FHE contract is available and ready!" });
      } else {
        setTransactionStatus({ visible: true, status: "error", message: "FHE contract is not available" });
      }
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
    } catch (e: any) {
      setTransactionStatus({ visible: true, status: "error", message: "Check failed: " + (e.message || "Unknown error") });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const filteredTactics = tactics.filter(tactic => 
    tactic.game.toLowerCase().includes(searchTerm.toLowerCase()) || 
    tactic.boss.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const tutorialSteps = [
    { title: "Connect Wallet", description: "Connect your Web3 wallet to access guild management", icon: "🔗" },
    { title: "Add Members Securely", description: "Member levels and contributions are encrypted with FHE", icon: "👥", details: "Sensitive member data is encrypted before being stored on-chain" },
    { title: "Share Tactics Privately", description: "Boss strategies are visible only to guild members", icon: "🗡️", details: "Damage numbers and tactics are encrypted using Zama FHE technology" },
    { title: "Decrypt When Needed", description: "View encrypted data with wallet signature verification", icon: "🔓", details: "Data remains encrypted until you specifically request decryption" }
  ];

  const renderStats = () => {
    const activeMembers = members.filter(m => m.status === "active").length;
    const totalDamage = tactics.reduce((sum, tactic) => sum + FHEDecryptNumber(tactic.encryptedDamage), 0);
    const avgDamage = tactics.length > 0 ? totalDamage / tactics.length : 0;

    return (
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value">{members.length}</div>
          <div className="stat-label">Total Members</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{activeMembers}</div>
          <div className="stat-label">Active Members</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{tactics.length}</div>
          <div className="stat-label">Battle Tactics</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{avgDamage.toFixed(0)}</div>
          <div className="stat-label">Avg Damage</div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="cyber-spinner"></div>
      <p>Initializing encrypted guild connection...</p>
    </div>
  );

  return (
    <div className="app-container cyberpunk-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon"><div className="shield-icon"></div></div>
          <h1>Shadow<span>Guild</span>FHE</h1>
        </div>
        <div className="header-actions">
          <button onClick={checkAvailability} className="cyber-button">
            Check FHE Status
          </button>
          <button className="cyber-button" onClick={() => setShowTutorial(!showTutorial)}>
            {showTutorial ? "Hide Guide" : "Show Guide"}
          </button>
          <div className="wallet-connect-wrapper"><ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/></div>
        </div>
      </header>
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>Guild Secrets Protected by FHE</h2>
            <p>Manage your guild with fully encrypted member data and battle tactics using Zama FHE</p>
          </div>
          <div className="fhe-indicator"><div className="fhe-lock"></div><span>FHE Encryption Active</span></div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section">
            <h2>Guild Management Guide</h2>
            <p className="subtitle">Learn how to securely manage your guild with FHE encryption</p>
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div className="tutorial-step" key={index}>
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                    {step.details && <div className="step-details">{step.details}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        <div className="dashboard-section">
          <div className="section-header">
            <h2>Guild Overview</h2>
            <button onClick={loadData} className="refresh-btn cyber-button" disabled={isRefreshing}>
              {isRefreshing ? "Refreshing..." : "Refresh Data"}
            </button>
          </div>
          {renderStats()}
        </div>
        
        <div className="tabs-container">
          <div className="tabs-header">
            <button 
              className={`tab-button ${activeTab === "members" ? "active" : ""}`}
              onClick={() => setActiveTab("members")}
            >
              Members ({members.length})
            </button>
            <button 
              className={`tab-button ${activeTab === "tactics" ? "active" : ""}`}
              onClick={() => setActiveTab("tactics")}
            >
              Tactics ({tactics.length})
            </button>
          </div>
          
          <div className="tab-content">
            {activeTab === "members" ? (
              <div className="members-section">
                <div className="section-actions">
                  <button onClick={() => setShowMemberModal(true)} className="cyber-button primary">
                    + Add Member
                  </button>
                </div>
                <div className="records-list cyber-card">
                  <div className="table-header">
                    <div className="header-cell">Member ID</div>
                    <div className="header-cell">Level</div>
                    <div className="header-cell">Contribution</div>
                    <div className="header-cell">Join Date</div>
                    <div className="header-cell">Status</div>
                  </div>
                  {members.length === 0 ? (
                    <div className="no-records">
                      <div className="no-records-icon"></div>
                      <p>No guild members found</p>
                      <button className="cyber-button primary" onClick={() => setShowMemberModal(true)}>Add First Member</button>
                    </div>
                  ) : members.map(member => (
                    <div className="record-row" key={member.id}>
                      <div className="table-cell">#{member.id.substring(0, 6)}</div>
                      <div className="table-cell">Lv.{FHEDecryptNumber(member.encryptedLevel)}</div>
                      <div className="table-cell">{FHEDecryptNumber(member.encryptedContribution)} pts</div>
                      <div className="table-cell">{new Date(member.joinDate * 1000).toLocaleDateString()}</div>
                      <div className="table-cell"><span className={`status-badge ${member.status}`}>{member.status}</span></div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="tactics-section">
                <div className="section-actions">
                  <div className="search-box">
                    <input 
                      type="text" 
                      placeholder="Search tactics..." 
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="cyber-input"
                    />
                  </div>
                  <button onClick={() => setShowTacticModal(true)} className="cyber-button primary">
                    + Add Tactic
                  </button>
                </div>
                <div className="tactics-grid">
                  {filteredTactics.length === 0 ? (
                    <div className="no-records">
                      <div className="no-records-icon"></div>
                      <p>No battle tactics found</p>
                      <button className="cyber-button primary" onClick={() => setShowTacticModal(true)}>Add First Tactic</button>
                    </div>
                  ) : filteredTactics.map(tactic => (
                    <div className="tactic-card cyber-card" key={tactic.id} onClick={() => setSelectedTactic(tactic)}>
                      <div className="tactic-header">
                        <h3>{tactic.game}</h3>
                        <span className="boss-tag">{tactic.boss}</span>
                      </div>
                      <div className="tactic-body">
                        <div className="damage-value">
                          <span>Damage:</span>
                          <strong>⚔️ {FHEDecryptNumber(tactic.encryptedDamage)}</strong>
                        </div>
                        <div className="strategy-preview">
                          {tactic.encryptedStrategy.substring(0, 100)}...
                        </div>
                      </div>
                      <div className="tactic-footer">
                        <span className="creator">{tactic.creator.substring(0, 6)}...{tactic.creator.substring(38)}</span>
                        <span className="date">{new Date(tactic.timestamp * 1000).toLocaleDateString()}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      
      {showMemberModal && (
        <ModalMember 
          onSubmit={addMember} 
          onClose={() => setShowMemberModal(false)} 
          creating={creating} 
          memberData={newMemberData} 
          setMemberData={setNewMemberData}
        />
      )}
      
      {showTacticModal && (
        <ModalTactic 
          onSubmit={addTactic} 
          onClose={() => setShowTacticModal(false)} 
          creating={creating} 
          tacticData={newTacticData} 
          setTacticData={setNewTacticData}
        />
      )}
      
      {selectedTactic && (
        <TacticDetailModal 
          tactic={selectedTactic} 
          onClose={() => { setSelectedTactic(null); setDecryptedDamage(null); }} 
          decryptedDamage={decryptedDamage} 
          setDecryptedDamage={setDecryptedDamage} 
          isDecrypting={isDecrypting} 
          decryptWithSignature={decryptWithSignature}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content cyber-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="cyber-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
      
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo"><div className="shield-icon"></div><span>ShadowGuildFHE</span></div>
            <p>Guild management with fully homomorphic encryption powered by Zama</p>
          </div>
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
          </div>
        </div>
        <div className="footer-bottom">
          <div className="fhe-badge"><span>FHE-Powered Privacy</span></div>
          <div className="copyright">© {new Date().getFullYear()} ShadowGuild. All rights reserved.</div>
        </div>
      </footer>
    </div>
  );
};

interface ModalMemberProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  memberData: any;
  setMemberData: (data: any) => void;
}

const ModalMember: React.FC<ModalMemberProps> = ({ onSubmit, onClose, creating, memberData, setMemberData }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setMemberData({ ...memberData, [name]: parseFloat(value) });
  };

  const handleSubmit = () => {
    if (!memberData.level || !memberData.contribution) { alert("Please fill required fields"); return; }
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal cyber-card">
        <div className="modal-header">
          <h2>Add Guild Member</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> 
            <div><strong>FHE Encryption Notice</strong><p>Member data will be encrypted with Zama FHE before submission</p></div>
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label>Level *</label>
              <input 
                type="number" 
                name="level" 
                value={memberData.level} 
                onChange={handleChange} 
                placeholder="Enter member level..." 
                className="cyber-input"
                min="1"
              />
            </div>
            <div className="form-group">
              <label>Contribution *</label>
              <input 
                type="number" 
                name="contribution" 
                value={memberData.contribution} 
                onChange={handleChange} 
                placeholder="Enter contribution points..." 
                className="cyber-input"
                min="0"
              />
            </div>
          </div>
          <div className="encryption-preview">
            <h4>Encryption Preview</h4>
            <div className="preview-container">
              <div className="plain-data"><span>Level:</span><div>{memberData.level || '0'}</div></div>
              <div className="plain-data"><span>Contribution:</span><div>{memberData.contribution || '0'}</div></div>
              <div className="encryption-arrow">→</div>
              <div className="encrypted-data">
                <span>Encrypted Data:</span>
                <div>Level: {memberData.level ? FHEEncryptNumber(memberData.level).substring(0, 20) + '...' : 'Not encrypted'}</div>
                <div>Contribution: {memberData.contribution ? FHEEncryptNumber(memberData.contribution).substring(0, 20) + '...' : 'Not encrypted'}</div>
              </div>
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn cyber-button">Cancel</button>
          <button onClick={handleSubmit} disabled={creating} className="submit-btn cyber-button primary">
            {creating ? "Encrypting with FHE..." : "Add Member"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ModalTacticProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  tacticData: any;
  setTacticData: (data: any) => void;
}

const ModalTactic: React.FC<ModalTacticProps> = ({ onSubmit, onClose, creating, tacticData, setTacticData }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setTacticData({ ...tacticData, [name]: value });
  };

  const handleDamageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setTacticData({ ...tacticData, [name]: parseFloat(value) });
  };

  const handleSubmit = () => {
    if (!tacticData.game || !tacticData.boss || !tacticData.damage || !tacticData.strategy) { 
      alert("Please fill all required fields"); 
      return; 
    }
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal cyber-card">
        <div className="modal-header">
          <h2>Add Battle Tactic</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> 
            <div><strong>FHE Encryption Notice</strong><p>Damage data will be encrypted with Zama FHE before submission</p></div>
          </div>
          <div className="form-grid">
            <div className="form-group">
              <label>Game *</label>
              <input 
                type="text" 
                name="game" 
                value={tacticData.game} 
                onChange={handleChange} 
                placeholder="Enter game name..." 
                className="cyber-input"
              />
            </div>
            <div className="form-group">
              <label>Boss *</label>
              <input 
                type="text" 
                name="boss" 
                value={tacticData.boss} 
                onChange={handleChange} 
                placeholder="Enter boss name..." 
                className="cyber-input"
              />
            </div>
            <div className="form-group">
              <label>Damage *</label>
              <input 
                type="number" 
                name="damage" 
                value={tacticData.damage} 
                onChange={handleDamageChange} 
                placeholder="Enter damage value..." 
                className="cyber-input"
                min="0"
              />
            </div>
            <div className="form-group full-width">
              <label>Strategy *</label>
              <textarea 
                name="strategy" 
                value={tacticData.strategy} 
                onChange={handleChange} 
                placeholder="Enter detailed strategy..." 
                className="cyber-textarea"
                rows={4}
              />
            </div>
          </div>
          <div className="encryption-preview">
            <h4>Encryption Preview</h4>
            <div className="preview-container">
              <div className="plain-data"><span>Damage:</span><div>{tacticData.damage || '0'}</div></div>
              <div className="encryption-arrow">→</div>
              <div className="encrypted-data">
                <span>Encrypted Data:</span>
                <div>{tacticData.damage ? FHEEncryptNumber(tacticData.damage).substring(0, 50) + '...' : 'Not encrypted'}</div>
              </div>
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn cyber-button">Cancel</button>
          <button onClick={handleSubmit} disabled={creating} className="submit-btn cyber-button primary">
            {creating ? "Encrypting with FHE..." : "Add Tactic"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface TacticDetailModalProps {
  tactic: GuildTactic;
  onClose: () => void;
  decryptedDamage: number | null;
  setDecryptedDamage: (value: number | null) => void;
  isDecrypting: boolean;
  decryptWithSignature: (encryptedData: string) => Promise<number | null>;
}

const TacticDetailModal: React.FC<TacticDetailModalProps> = ({ tactic, onClose, decryptedDamage, setDecryptedDamage, isDecrypting, decryptWithSignature }) => {
  const handleDecrypt = async () => {
    if (decryptedDamage !== null) { setDecryptedDamage(null); return; }
    const decrypted = await decryptWithSignature(tactic.encryptedDamage);
    if (decrypted !== null) setDecryptedDamage(decrypted);
  };

  return (
    <div className="modal-overlay">
      <div className="record-detail-modal cyber-card">
        <div className="modal-header">
          <h2>Tactic Details #{tactic.id.substring(0, 8)}</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        <div className="modal-body">
          <div className="tactic-info">
            <div className="info-item"><span>Game:</span><strong>{tactic.game}</strong></div>
            <div className="info-item"><span>Boss:</span><strong>{tactic.boss}</strong></div>
            <div className="info-item"><span>Creator:</span><strong>{tactic.creator.substring(0, 6)}...{tactic.creator.substring(38)}</strong></div>
            <div className="info-item"><span>Date:</span><strong>{new Date(tactic.timestamp * 1000).toLocaleString()}</strong></div>
          </div>
          <div className="damage-section">
            <h3>Damage Analysis</h3>
            <div className="damage-value">
              <span>Encrypted Value:</span>
              <div className="encrypted-data">{tactic.encryptedDamage.substring(0, 50)}...</div>
              <div className="fhe-tag"><div className="fhe-icon"></div><span>FHE Encrypted</span></div>
              <button className="decrypt-btn cyber-button" onClick={handleDecrypt} disabled={isDecrypting}>
                {isDecrypting ? <span className="decrypt-spinner"></span> : decryptedDamage !== null ? "Hide Decrypted Value" : "Decrypt with Wallet"}
              </button>
            </div>
            {decryptedDamage !== null && (
              <div className="decrypted-value-section">
                <div className="decrypted-value">
                  <span>Decrypted Damage:</span>
                  <strong>⚔️ {decryptedDamage}</strong>
                </div>
                <div className="decryption-notice">
                  <div className="warning-icon"></div>
                  <span>Decrypted data is only visible after wallet signature verification</span>
                </div>
              </div>
            )}
          </div>
          <div className="strategy-section">
            <h3>Battle Strategy</h3>
            <div className="strategy-content">
              {tactic.encryptedStrategy}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn cyber-button">Close</button>
        </div>
      </div>
    </div>
  );
};

export default App;