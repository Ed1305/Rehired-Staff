import React, { useMemo, useState } from 'react';
import { EmployeeRecord } from '../lib/excelParser';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

interface DashboardProps {
  records: EmployeeRecord[];
  selectedBranch: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function Dashboard({ records, selectedBranch }: DashboardProps) {
  const filteredRecords = useMemo(() => {
    if (selectedBranch === 'All Branches') return records;
    return records.filter(r => r.branch === selectedBranch);
  }, [records, selectedBranch]);

  // Get unique months available in data
  const availableMonths = useMemo(() => {
    const unique = new Set(filteredRecords.map(r => `${r.month} ${r.year}`));
    return Array.from(unique).sort((a: string, b: string) => {
      const [mA, yA] = a.split(' ');
      const [mB, yB] = b.split(' ');
      if (yA !== yB) return parseInt(yA) - parseInt(yB);
      return MONTHS.indexOf(mA) - MONTHS.indexOf(mB);
    });
  }, [filteredRecords]);

  const [selectedMonthYear, setSelectedMonthYear] = useState<string>(availableMonths[availableMonths.length - 1] || '');
  const [selectedTeam, setSelectedTeam] = useState<string>('All Teams');

  const availableTeams = useMemo(() => {
    const teams = new Set<string>();
    filteredRecords.forEach(r => {
      if (r.team) teams.add(r.team);
    });
    return Array.from(teams).sort();
  }, [filteredRecords]);

  const currentMonthRecords = useMemo(() => {
    if (!selectedMonthYear) return [];
    const [month, year] = selectedMonthYear.split(' ');
    return filteredRecords.filter(r => {
      if (r.month !== month || r.year !== parseInt(year)) return false;
      if (selectedTeam !== 'All Teams' && r.team !== selectedTeam) return false;
      return true;
    });
  }, [filteredRecords, selectedMonthYear, selectedTeam]);

  const previousMonthRecords = useMemo(() => {
    if (!selectedMonthYear) return [];
    const [month, year] = selectedMonthYear.split(' ');
    let prevMonthIdx = MONTHS.indexOf(month) - 1;
    let prevYear = parseInt(year);
    if (prevMonthIdx < 0) {
      prevMonthIdx = 11;
      prevYear--;
    }
    const prevMonth = MONTHS[prevMonthIdx];
    return filteredRecords.filter(r => {
      if (r.month !== prevMonth || r.year !== prevYear) return false;
      if (selectedTeam !== 'All Teams' && r.team !== selectedTeam) return false;
      return true;
    });
  }, [filteredRecords, selectedMonthYear, selectedTeam]);

  // Analysis
  const analysis = useMemo(() => {
    const currentMap = new Map<string, EmployeeRecord>(currentMonthRecords.map(r => [r.empCode, r]));
    const prevMap = new Map<string, EmployeeRecord>(previousMonthRecords.map(r => [r.empCode, r]));
    const prevNameMap = new Map<string, EmployeeRecord>(previousMonthRecords.map(r => [r.employeeName.toLowerCase().trim(), r]));

    const newHires: EmployeeRecord[] = [];
    const rehired: EmployeeRecord[] = [];
    const movements: { empCode: string; name: string; prevStatusTeam: string; currStatusTeam: string; changeType: string; type: 'left' | 'change' | 'rehire' }[] = [];
    let leftCount = 0;

    const getLeftReason = (r: EmployeeRecord) => {
      if (r.resigned) return 'Resigned';
      if (r.terminated) return 'Terminated';
      if (r.awol) return 'AWOL';
      if (r.failedPractical) return 'Failed Practical';
      if (r.droppedOutIncubation) return 'Dropped Out Incubation';
      if (r.maternityLeave) return 'Maternity Leave';
      return null;
    };

    // Check current vs previous
    currentMonthRecords.forEach(curr => {
      // Find prev by exact code first, fallback to exact clean name (to catch cross-branch rehires with new codes)
      const prev = prevMap.get(curr.empCode) || prevNameMap.get(curr.employeeName.toLowerCase().trim());
      const currLeftReason = getLeftReason(curr);

      if (currLeftReason) {
        // Is this the first time they are marked as left, or were they active last month?
        const prevLeftReason = prev ? getLeftReason(prev) : null;
        if (!prev || !prevLeftReason) {
          leftCount++;
          movements.push({
            empCode: curr.empCode,
            name: curr.employeeName,
            prevStatusTeam: prev ? (prev.team || 'Active') : 'Not in previous month',
            currStatusTeam: `Left (${currLeftReason})`,
            changeType: 'Resigned/Left',
            type: 'left'
          });
        }
        return; // If they are currently left, they are not a rehire or team change.
      }

      // If we reach here, `curr` is ACTIVE (!currLeftReason)
      if (!prev) {
        // Was not in previous month AT ALL (or transferred branch). Were they in an older month ANYWHERE?
        const [currMonth, currYear] = [curr.month, curr.year];
        const existedBefore = records.some(r => {
          const codeMatch = r.empCode === curr.empCode;
          const nameMatch = r.employeeName.toLowerCase().trim() === curr.employeeName.toLowerCase().trim();
          if (!codeMatch && !nameMatch) return false;
          // Must be older month
          if (r.year > currYear) return false;
          if (r.year === currYear && MONTHS.indexOf(r.month) >= MONTHS.indexOf(currMonth)) return false;
          return true;
        });

        if (existedBefore) {
          rehired.push(curr);
          movements.push({
            empCode: curr.empCode,
            name: curr.employeeName,
            prevStatusTeam: 'Missing / Gap',
            currStatusTeam: curr.team || 'Active',
            changeType: 'Rehired',
            type: 'rehire'
          });
        } else {
          newHires.push(curr);
        }
      } else {
        // Existed in previous month
        const prevLeftReason = getLeftReason(prev);

        if (prevLeftReason) {
          // They had a left reason last month, but are active this month! REHIRE!
          rehired.push(curr);
          movements.push({
             empCode: curr.empCode,
             name: curr.employeeName,
             prevStatusTeam: prev.team ? `${prevLeftReason} (${prev.team})` : prevLeftReason,
             currStatusTeam: curr.team || 'Active',
             changeType: 'Rehired',
             type: 'rehire'
          });
        } else if (curr.team && prev.team && curr.team !== prev.team) {
          // Active last month, active this month. Check for team changes.
          movements.push({
            empCode: curr.empCode,
            name: curr.employeeName,
            prevStatusTeam: prev.team,
            currStatusTeam: curr.team,
            changeType: 'Team Transfer',
            type: 'change'
          });
        }
      }
    });

    // Check who disappeared entirely
    previousMonthRecords.forEach(prev => {
      const prevLeftReason = getLeftReason(prev);
      const isMissingByCode = !currentMap.has(prev.empCode);
      const isMissingByName = !currentMonthRecords.some(r => r.employeeName.toLowerCase().trim() === prev.employeeName.toLowerCase().trim());
      
      // If missing by both code and name, they fell off the register entirely
      if (!prevLeftReason && isMissingByCode && isMissingByName) {
        leftCount++;
        movements.push({
          empCode: prev.empCode,
          name: prev.employeeName,
          prevStatusTeam: prev.team || 'Active',
          currStatusTeam: 'Missing',
          changeType: 'Left (Missing)',
          type: 'left'
        });
      }
    });

    // Team Stats
    const teamStats: Record<string, number> = {};
    const branchStats: Record<string, number> = {};

    currentMonthRecords.forEach(r => {
      if (!getLeftReason(r)) {
        if (r.team) {
          teamStats[r.team] = (teamStats[r.team] || 0) + 1;
        }
        branchStats[r.branch] = (branchStats[r.branch] || 0) + 1;
      }
    });

    // Yearly Stats
    const selectedYear = selectedMonthYear ? parseInt(selectedMonthYear.split(' ')[1]) : new Date().getFullYear();
    const yearlyRecords = filteredRecords.filter(r => r.year === selectedYear);
    const yearlyMonths = new Set(yearlyRecords.map(r => r.month));
    
    let yearlyTotalEmployees = 0;
    const uniqueYearlyEmployees = new Set(yearlyRecords.map(r => r.empCode));
    
    // To calculate yearly rehires, we can count all rehires that happened in this year
    const allRehiresInYear = new Set();
    const allRehiresInYearNames = new Set<string>();
    
    yearlyRecords.forEach(curr => {
      // If currently left, they aren't a rehire this month
      if (getLeftReason(curr)) return;

      // Was this person a rehire in THIS month?
      let prevMonthIdx = MONTHS.indexOf(curr.month) - 1;
      let prevYear = curr.year;
      if (prevMonthIdx < 0) {
        prevMonthIdx = 11;
        prevYear--;
      }
      const prevMonth = MONTHS[prevMonthIdx];
      
      const prevRecord = records.find(r => 
        (r.empCode === curr.empCode || r.employeeName.toLowerCase().trim() === curr.employeeName.toLowerCase().trim()) 
        && r.month === prevMonth && r.year === prevYear
      );

      // Check if they existed in ANY older month
      const existedBefore = records.some(r => {
        const matchCode = r.empCode === curr.empCode;
        const matchName = r.employeeName.toLowerCase().trim() === curr.employeeName.toLowerCase().trim();
        if (!matchCode && !matchName) return false;
        if (r.year > curr.year) return false;
        if (r.year === curr.year && MONTHS.indexOf(r.month) >= MONTHS.indexOf(curr.month)) return false;
        return true;
      });

      if (existedBefore) {
        // Gap rehire or Status rehire
        if (!prevRecord || getLeftReason(prevRecord)) {
          // Store by unique name to avoid double-counting if they change codes
          allRehiresInYear.add(`${curr.employeeName.toLowerCase().trim()}-${curr.month}`);
          allRehiresInYearNames.add(curr.employeeName);
        }
      }
    });

    const yearlyRehireRate = uniqueYearlyEmployees.size > 0 
      ? ((allRehiresInYear.size / uniqueYearlyEmployees.size) * 100).toFixed(2) 
      : '0.00';

    return {
      newHires,
      rehired,
      movements,
      leftCount,
      teamStats,
      branchStats,
      totalEmployees: currentMonthRecords.length,
      rehireRate: currentMonthRecords.length > 0 ? ((rehired.length / currentMonthRecords.length) * 100).toFixed(2) : '0.00',
      yearlyRehires: allRehiresInYear.size,
      yearlyRehireNames: Array.from(allRehiresInYearNames),
      yearlyRehireRate,
      selectedYear
    };
  }, [currentMonthRecords, previousMonthRecords, filteredRecords, records, selectedMonthYear]);

  const chartData = Object.entries(analysis.teamStats).map(([name, count]) => ({
    name,
    Employees: count as number
  })).sort((a, b) => b.Employees - a.Employees);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between border-b border-line pb-4 gap-4">
        <h2 className="font-serif italic text-[16px]">Dashboard Analysis</h2>
        <div className="flex flex-wrap gap-[15px]">
          <div className="flex flex-col gap-[5px]">
            <label className="text-[10px] font-bold uppercase">Selected Month</label>
            <select
              value={selectedMonthYear}
              onChange={(e) => setSelectedMonthYear(e.target.value)}
              className="p-2 font-sans text-[13px] border border-line bg-white rounded-none w-40"
            >
              {availableMonths.map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
          
          {availableTeams.length > 0 && (
            <div className="flex flex-col gap-[5px]">
              <label className="text-[10px] font-bold uppercase">Team Filter</label>
              <select
                value={selectedTeam}
                onChange={(e) => {
                  setSelectedTeam(e.target.value);
                }}
                className="p-2 font-sans text-[13px] border border-line bg-white rounded-none w-40"
              >
                <option value="All Teams">All Teams</option>
                {availableTeams.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-[15px]">
        <StatCard
          title="Total Employees"
          value={analysis.totalEmployees}
          trend={previousMonthRecords.length > 0 ? analysis.totalEmployees - previousMonthRecords.length : undefined}
        />
        <StatCard
          title="Rehired This Month"
          value={analysis.rehired.length}
          subtitle={`Rate: ${analysis.rehireRate}%`}
          valueColor="text-accent"
          tooltipText={analysis.rehired.length > 0 ? analysis.rehired.map(e => e.employeeName).join('\n') : undefined}
        />
        <StatCard
          title={`Rehired in ${analysis.selectedYear}`}
          value={analysis.yearlyRehires}
          subtitle={`Yearly Rate: ${analysis.yearlyRehireRate}%`}
          valueColor="text-accent"
          tooltipText={analysis.yearlyRehireNames.length > 0 ? analysis.yearlyRehireNames.join('\n') : undefined}
        />
        <StatCard
          title="Employees Left"
          value={analysis.leftCount}
          valueColor="text-danger"
          tooltipText={analysis.movements.filter(m => m.type === 'left').length > 0 ? analysis.movements.filter(m => m.type === 'left').map(m => m.name).join('\n') : undefined}
        />
        <StatCard
          title="Status Changes"
          value={analysis.movements.filter(m => m.type === 'change').length}
          valueColor="text-success"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-[15px]">
        <div className="flex flex-col gap-[15px]">
          <div className="border border-line bg-white p-[15px]">
            <h3 className="font-serif italic text-[12px] border-b border-line pb-[5px] mb-[10px] opacity-70">Employees per Team</h3>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{fontSize: 10, fontFamily: 'Courier New'}} interval={0} angle={-45} textAnchor="end" height={80} />
                  <YAxis tick={{fontSize: 10, fontFamily: 'Courier New'}} />
                  <Tooltip contentStyle={{ borderRadius: 0, border: '1px solid #141414', fontSize: '12px' }} />
                  <Bar dataKey="Employees" fill="#141414" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="border border-line bg-white p-[15px]">
            <h3 className="font-serif italic text-[12px] border-b border-line pb-[5px] mb-[10px] opacity-70">Employees per Branch</h3>
            <div className="flex flex-col gap-2">
              {Object.entries(analysis.branchStats).map(([branch, count]) => (
                <div key={branch} className="flex items-center justify-between text-[12px] border-b border-[#EEE] pb-1">
                  <span className="font-bold">{branch}</span>
                  <span className="font-mono font-bold">{count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="border border-line bg-white flex flex-col overflow-hidden max-h-[800px]">
          <div className="p-[15px] border-b border-line">
             <h3 className="font-serif italic text-[12px] opacity-70">Status Changes & Movement</h3>
          </div>
          <div className="flex-1 overflow-y-auto">
            {analysis.movements.length === 0 ? (
              <p className="text-[12px] text-ink/60 italic p-[15px]">No significant changes detected for this month.</p>
            ) : (
              <div className="flex flex-col">
                <div className="grid grid-cols-[1.5fr_1.5fr_1.5fr_1fr] bg-ink text-bg text-[10px] font-bold uppercase p-[8px_10px] sticky top-0 z-10">
                  <div>Employee Name</div>
                  <div>Previous Status/Team</div>
                  <div>Current Status/Team</div>
                  <div>Change Type</div>
                </div>
                {analysis.movements.map((movement, i) => {
                  let badgeColor = 'border-[#666] text-[#666] bg-[#EEE]/30';
                  if (movement.type === 'left') badgeColor = 'border-danger text-danger bg-danger/10';
                  if (movement.type === 'rehire') badgeColor = 'border-accent text-accent bg-accent/10';
                  if (movement.type === 'change') badgeColor = 'border-success text-success bg-success/10';
                  
                  return (
                    <div key={i} className="grid grid-cols-[1.5fr_1.5fr_1.5fr_1fr] text-[12px] border-b border-[#EEE] p-[8px_10px] items-center hover:bg-[#f9f9f9] gap-2">
                      <div className="flex flex-col">
                        <span className="font-bold">{movement.name}</span>
                        <span className="font-mono text-[9px] opacity-60">{movement.empCode}</span>
                      </div>
                      <div className="text-[11px] text-[#444] break-words pr-2">{movement.prevStatusTeam}</div>
                      <div className="text-[11px] text-[#444] break-words pr-2">{movement.currStatusTeam}</div>
                      <div>
                        <span className={`text-[9.5px] px-[6px] py-[3px] uppercase font-bold border rounded-[2px] text-center whitespace-nowrap overflow-hidden text-ellipsis ${badgeColor}`}>
                          {movement.changeType}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ title, value, valueColor, subtitle, trend, tooltipText }: { title: string, value: number | string, valueColor?: string, subtitle?: string, trend?: number, tooltipText?: string }) {
  return (
    <div className="border border-line p-[15px] bg-white flex flex-col justify-between min-h-[100px] relative group">
      <div className="flex flex-col gap-2">
        <span className="text-[10px] font-bold uppercase opacity-60">{title}</span>
        <span className={`font-mono text-[24px] font-bold ${valueColor || ''}`}>{value}</span>
      </div>
      {subtitle && <span className="text-[11px] italic text-ink/60 mt-2">{subtitle}</span>}
      {trend !== undefined && (
        <span className={`text-[11px] font-bold mt-1 ${trend > 0 ? 'text-success' : trend < 0 ? 'text-danger' : 'text-ink/60'}`}>
          {trend > 0 ? '+' : ''}{trend} from last month
        </span>
      )}
      {tooltipText && (
        <div className="absolute top-[-10px] left-1/2 -translate-x-1/2 -translate-y-full hidden group-hover:block bg-ink text-bg text-[11px] p-2 rounded shadow-lg z-50 whitespace-pre text-left min-w-[200px] max-h-[300px] overflow-y-auto pointer-events-none">
          <div className="font-bold mb-1 opacity-60 border-b border-[#333] pb-1 uppercase text-[9px]">{title} Details</div>
          {tooltipText}
        </div>
      )}
    </div>
  );
}
