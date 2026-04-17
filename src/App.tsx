import React, { useState, useEffect } from 'react';
import { FileUpload } from './components/FileUpload';
import { parseEmployeeData, EmployeeRecord } from './lib/excelParser';
import { Dashboard } from './components/Dashboard';
import { supabase } from './lib/supabase';
import { Server, ShieldAlert } from 'lucide-react';

export default function App() {
  const [records, setRecords] = useState<EmployeeRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState<string>('All Branches');
  const [isSupabaseConnected, setIsSupabaseConnected] = useState(!!supabase);
  const [syncing, setSyncing] = useState(false);
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [passwordError, setPasswordError] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    
    // Fetch initial data
    const fetchRecords = async () => {
      setSyncing(true);
      try {
        let allData: any[] = [];
        let from = 0;
        const step = 1000;
        while (true) {
          const { data, error: fetchErr } = await supabase
            .from('monthly_rosters')
            .select('*')
            .range(from, from + step - 1);
          if (fetchErr) throw fetchErr;
          if (data && data.length > 0) {
            allData = [...allData, ...data];
          }
          if (!data || data.length < step) {
            break;
          }
          from += step;
        }
        setRecords(allData as EmployeeRecord[]);
      } catch (err) {
        console.error('Error fetching from Supabase:', err);
      } finally {
        setSyncing(false);
      }
    };
    
    fetchRecords();

    let debounceTimer: any = null;

    // Subscribe to realtime changes
    const channel = supabase.channel('realtime:monthly_rosters')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'monthly_rosters' },
        (payload) => {
          // Debounce fetch to avoid gotrue lock timeouts when mass inserting
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            fetchRecords();
          }, 1500);
        }
      )
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, []);

  const handleFileSelect = async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const newRecords = await parseEmployeeData(file);
      if (newRecords.length === 0) {
        setError('No valid data found in the selected sheets (INVNT CAPE TOWN, ALPHA).');
      } else {
        const newBranchMonthYears = new Set(newRecords.map(r => `${r.branch}|${r.month}|${r.year}`));

        // If connected to Supabase, sync to cloud
        if (supabase) {
          setSyncing(true);
          // Delete old overlapping data for these specific branch/month/year combos
          for (const bmy of newBranchMonthYears) {
            const [b, m, y] = bmy.split('|');
            await supabase.from('monthly_rosters').delete().match({ branch: b, month: m, year: parseInt(y) });
          }
          
          // Insert in batches of 500 to prevent payload too large errors
          const batchSize = 500;
          for (let i = 0; i < newRecords.length; i += batchSize) {
            const batch = newRecords.slice(i, i + batchSize);
            const { error: insertErr } = await supabase.from('monthly_rosters').insert(batch);
            if (insertErr) throw insertErr;
          }
          setSyncing(false);
          // No need to manually setRecords here since the realtime subscription will refetch instantly.
          // But as a fallback/immediate UI update:
        }

        setRecords(prev => {
          const filtered = prev.filter(r => !newBranchMonthYears.has(`${r.branch}|${r.month}|${r.year}`));
          return [...filtered, ...newRecords];
        });
      }
    } catch (err) {
      setError('Error parsing or syncing file. Please ensure it is a valid Excel file with the correct format.');
      console.error(err);
      setSyncing(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col border border-line font-sans">
      <header className="h-[60px] border-b-2 border-line flex items-center justify-between px-5 bg-white shrink-0 shadow-sm relative z-10">
        <div className="flex items-center gap-3">
          <div className="font-serif italic font-bold text-[20px]">Rehire Analytics Pro</div>
          <button 
            onClick={() => setIsAdminMode(!isAdminMode)}
            className={`p-2 rounded-sm transition-colors border ${isAdminMode ? 'bg-ink text-bg border-ink' : 'bg-transparent text-ink/40 border-transparent hover:bg-black/5 hover:text-ink'}`}
            title="Toggle Server/Admin Mode"
          >
            <Server className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${isSupabaseConnected ? 'bg-success' : 'bg-warning'}`} />
            <span className="font-mono text-[11px] uppercase">
              {isSupabaseConnected ? (syncing ? 'Syncing...' : 'Live (Supabase Connected)') : 'Local Mode'}
            </span>
          </div>
        </div>
      </header>

      <main className="flex flex-1 overflow-hidden">
        <aside className="w-[240px] border-r border-line flex flex-col bg-[#fafafa] shrink-0 overflow-y-auto">
          {isAdminMode && (
            <>
              <div className="p-[15px] flex flex-col gap-5 border-b border-line bg-white">
                <div className="flex flex-col gap-[5px]">
                  <div className="flex items-center gap-2 border-b border-line pb-[5px] mb-[10px] opacity-70">
                    <ShieldAlert className="w-3 h-3" />
                    <div className="font-serif italic text-[12px]">Server Panel</div>
                  </div>

                  {!isAdminAuthenticated ? (
                    <form 
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (adminPassword === '**access') {
                          setIsAdminAuthenticated(true);
                          setPasswordError(false);
                          setAdminPassword('');
                        } else {
                          setPasswordError(true);
                        }
                      }}
                      className="flex flex-col gap-3 mt-2"
                    >
                      <div className="flex flex-col gap-1">
                        <label className="text-[10px] font-bold uppercase">Admin Password</label>
                        <input 
                          type="password" 
                          value={adminPassword}
                          onChange={(e) => {
                            setAdminPassword(e.target.value);
                            setPasswordError(false);
                          }}
                          className={`p-2 font-sans text-xs border ${passwordError ? 'border-danger focus:border-danger' : 'border-line focus:border-ink'} focus:outline-none transition-colors w-full rounded-sm`}
                          placeholder="Enter password..."
                        />
                        {passwordError && <span className="text-[10px] text-danger font-bold uppercase mt-1">Access Denied</span>}
                      </div>
                      <button type="submit" className="bg-ink text-bg font-bold uppercase text-[10px] p-2 hover:opacity-80 rounded-sm transition-opacity">
                        Unlock Server
                      </button>
                    </form>
                   ) : (
                    <>
                      <label className="text-[10px] font-bold uppercase mt-2">Upload New Month</label>
                      <FileUpload onFileSelect={handleFileSelect} />
                      {loading && <p className="text-[10px] uppercase font-bold text-ink/60 mt-1">Processing file...</p>}
                      {error && <p className="text-[10px] uppercase font-bold text-danger mt-1">{error}</p>}
                      
                      <button 
                        onClick={() => setIsAdminAuthenticated(false)}
                        className="text-[10px] font-bold uppercase text-danger mt-4 text-left hover:underline w-max"
                      >
                        Lock Server Panel
                      </button>
                    </>
                  )}
                </div>
              </div>

              {isAdminAuthenticated && !isSupabaseConnected && (
                <div className="p-[15px] bg-warning/10 border-b border-warning/20">
                  <h4 className="text-[11px] font-bold uppercase text-warning mb-1">Setup Cloud Database</h4>
                  <p className="text-[10px] text-ink/70 leading-relaxed">
                    To share this dashboard with management in real-time, connect your Supabase project. Add your URL and Anon Key to Secrets / Environment Variables and restart.
                  </p>
                </div>
              )}
            </>
          )}

          {records.length > 0 && (
            <div className="p-[15px] flex flex-col gap-[5px] bg-[#fafafa]">
              <div className="font-serif italic text-[12px] border-b border-line pb-[5px] mb-[10px] opacity-70">Filter Parameters</div>
              <label className="text-[10px] font-bold uppercase mt-1">Branch / Team</label>
              <select 
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className="p-2 font-sans text-[13px] border border-line bg-white rounded-none focus:outline-none w-full"
              >
                <option value="All Branches">All Branches</option>
                <option value="INVNT CAPE TOWN">INVNT CAPE TOWN</option>
                <option value="ALPHA">ALPHA</option>
              </select>
            </div>
          )}
        </aside>

        <div className="flex-1 flex flex-col overflow-y-auto bg-bg">
          {records.length > 0 ? (
            <div className="p-5">
              <Dashboard records={records} selectedBranch={selectedBranch} />
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-ink/40 font-serif italic text-sm p-5 text-center">
              {syncing ? 'Fetching records from cloud...' : 'Upload an Excel file or connect database to begin analysis.'}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
