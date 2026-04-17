import * as XLSX from 'xlsx';
import { parse, isValid, format } from 'date-fns';

export interface EmployeeRecord {
  empCode: string;
  employeeName: string;
  startDate: string | null;
  team: string | null;
  incubation: string | null;
  resigned: string | null;
  awol: string | null;
  terminated: string | null;
  failedPractical: string | null;
  terminationDate: string | null;
  maternityLeave: string | null;
  returnDate: string | null;
  droppedOutIncubation: string | null;
  branch: string;
  month: string;
  year: number;
}

export function extractMonthYear(filename: string): { month: string, year: number } | null {
  const monthNames = [
    'january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'
  ];
  const shortMonths = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  
  const lowerFilename = filename.toLowerCase().replace(/[-_]/g, ' ');
  
  let foundMonth = '';

  // Try full months first
  for (let i = 0; i < monthNames.length; i++) {
    if (lowerFilename.includes(monthNames[i])) {
      foundMonth = monthNames[i];
      break;
    }
  }

  // Try short months if no full month found
  if (!foundMonth) {
    for (let i = 0; i < shortMonths.length; i++) {
      const regex = new RegExp(`\\b${shortMonths[i]}\\b`);
      if (regex.test(lowerFilename)) {
        foundMonth = monthNames[i];
        break;
      }
    }
  }

  const yearMatch = lowerFilename.match(/(?:^|\b)(20\d{2})(?:\b|$)/);
  const year = yearMatch ? parseInt(yearMatch[1], 10) : new Date().getFullYear();

  if (foundMonth) {
    return { month: foundMonth.charAt(0).toUpperCase() + foundMonth.slice(1), year };
  }
  return null;
}

function extractMonthYearFromSheet(jsonData: any[][]): { month: string, year: number } | null {
  const monthNames = [
    'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'
  ];
  const shortMonths = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  
  let foundMonth: string | null = null;
  let foundYear: number | null = null;

  for (let i = 0; i < Math.min(30, jsonData.length); i++) {
    const row = jsonData[i];
    if (!row || !Array.isArray(row)) continue;
    
    for (let j = 0; j < row.length; j++) {
      const cell = row[j];
      if (typeof cell === 'string') {
        const upperCell = cell.toUpperCase();
        
        if (!foundYear) {
          const yearMatch = upperCell.match(/(?:^|\b)(20\d{2})(?:\b|$)/);
          if (yearMatch) foundYear = parseInt(yearMatch[1], 10);
        }

        if (!foundMonth) {
          for (let m = 0; m < monthNames.length; m++) {
            const regex = new RegExp(`\\b${monthNames[m]}\\b`);
            if (regex.test(upperCell)) {
              foundMonth = monthNames[m].charAt(0) + monthNames[m].slice(1).toLowerCase();
              break;
            }
          }
          if (!foundMonth) {
            for (let m = 0; m < shortMonths.length; m++) {
              const regex = new RegExp(`\\b${shortMonths[m]}\\b`);
              if (regex.test(upperCell)) {
                foundMonth = monthNames[m].charAt(0) + monthNames[m].slice(1).toLowerCase();
                break;
              }
            }
          }
        }
      } else if (typeof cell === 'number') {
        if (!foundYear && cell >= 2000 && cell <= 2100) {
          foundYear = cell;
        }
      }
      
      if (foundMonth && foundYear) {
        return { month: foundMonth, year: foundYear };
      }
    }
  }
  
  if (foundMonth) {
    return { month: foundMonth, year: foundYear || new Date().getFullYear() };
  }
  
  return null;
}

function parseExcelDate(excelDate: any): string | null {
  if (!excelDate) return null;
  if (typeof excelDate === 'number') {
    const date = new Date(Math.round((excelDate - 25569) * 86400 * 1000));
    return isValid(date) ? format(date, 'yyyy-MM-dd') : null;
  }
  if (typeof excelDate === 'string') {
    const parsed = new Date(excelDate);
    if (isValid(parsed)) return format(parsed, 'yyyy-MM-dd');
    
    const formats = ['dd/MM/yyyy', 'MM/dd/yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd'];
    for (const f of formats) {
      const p = parse(excelDate, f, new Date());
      if (isValid(p)) return format(p, 'yyyy-MM-dd');
    }
  }
  return null;
}

export async function parseEmployeeData(file: File): Promise<EmployeeRecord[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        
        const targetSheetNames = workbook.SheetNames.filter(name => {
          const upper = name.toUpperCase().trim();
          return upper.includes('INVNT') || upper.includes('ALPHA');
        });
        
        if (targetSheetNames.length === 0) {
          reject(new Error(`No sheets found matching 'INVNT' or 'ALPHA'. Available sheets: ${workbook.SheetNames.join(', ')}`));
          return;
        }

        const records: EmployeeRecord[] = [];
        const debugInfo: string[] = [];
        
        const fileMonthYear = extractMonthYear(file.name);

        targetSheetNames.forEach(sheetName => {
          const sheet = workbook.Sheets[sheetName];
          if (!sheet) return;

          const jsonData = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as any[][];
          if (jsonData.length === 0) {
            debugInfo.push(`Sheet ${sheetName} is empty.`);
            return;
          }

          // Prefer filename for month/year, fallback to sheet content, fallback to current date
          const sheetMonthYear = fileMonthYear || extractMonthYearFromSheet(jsonData) || { month: 'Unknown', year: new Date().getFullYear() };

          let currentTeam: string | null = null;
          let currentStatusSection: string | null = null;
          let colMap: Record<string, number> | null = null;
          let processedCount = 0;
          let skippedNoTeam = 0;

          for (let i = 0; i < jsonData.length; i++) {
            const row = jsonData[i];
            if (!row || !Array.isArray(row) || row.length === 0) continue;

            // Check if this row is a column header row
            const isHeaderRow = row.some(cell => typeof cell === 'string' && (cell.toUpperCase().includes('EMP CODE') || cell.toUpperCase().includes('EMPLOYEE CODE') || cell.toUpperCase().includes('EMP_CODE')));
            
              if (isHeaderRow) {
              colMap = {};
              let newStatusSection: string | null = null;

              row.forEach((h, idx) => {
                if (typeof h !== 'string') return;
                const upperH = h.toUpperCase().trim();
                if (upperH.includes('EMP CODE') || upperH.includes('EMPLOYEE CODE') || upperH.includes('EMP_CODE')) colMap!['EMP CODE'] = idx;
                else if (upperH.includes('NAME') || upperH === 'AGENT' || upperH === 'EMPLOYEE' || upperH.includes('AGENT NAME') || upperH.includes('FULL NAME')) colMap!['EMPLOYEE NAME'] = idx;
                else if (upperH.includes('START DATE') || upperH.includes('DATE JOINED')) colMap!['START DATE'] = idx;
                else if (upperH.includes('TERMINATION DATE')) colMap!['TERMINATION DATE'] = idx;
                else if (upperH.includes('RETURN DATE')) colMap!['RETURN DATE'] = idx;
                
                // Status sections that double as the "Name" column header
                else if (upperH.includes('RESIGNED')) { colMap!['EMPLOYEE NAME'] = idx; newStatusSection = 'RESIGNED'; }
                else if (upperH.includes('AWOL')) { colMap!['EMPLOYEE NAME'] = idx; newStatusSection = 'AWOL'; }
                else if (upperH.includes('TERMINATED')) { colMap!['EMPLOYEE NAME'] = idx; newStatusSection = 'TERMINATED'; }
                else if (upperH.includes('FAILED PRACTICAL')) { colMap!['EMPLOYEE NAME'] = idx; newStatusSection = 'FAILED PRACTICAL'; }
                else if (upperH.includes('MATERNITY LEAVE')) { colMap!['EMPLOYEE NAME'] = idx; newStatusSection = 'MATERNITY LEAVE'; }
                else if (upperH.includes('DROPPED OUT INCUBATION') || upperH.includes('DROPPED OUT')) { colMap!['EMPLOYEE NAME'] = idx; newStatusSection = 'DROPPED OUT INCUBATION'; }
              });

              if (newStatusSection) {
                currentStatusSection = newStatusSection;
                currentTeam = null;
              }
              
              // Fallback: If we found EMP CODE but not EMPLOYEE NAME, assume it's the very next column
              if (colMap['EMP CODE'] !== undefined && colMap['EMPLOYEE NAME'] === undefined) {
                colMap['EMPLOYEE NAME'] = colMap['EMP CODE'] + 1;
              }
              
              continue;
            }

            // Check if this row is a section header
            // Usually section headers are in the first few columns
            let foundSection = false;
            for (let j = 0; j < Math.min(5, row.length); j++) {
              const cellValue = row[j]?.toString().toUpperCase().trim();
              if (cellValue) {
                if (cellValue.startsWith('TEAM')) {
                  currentTeam = row[j].toString().trim();
                  currentStatusSection = null;
                  foundSection = true;
                  break;
                } else if (cellValue.includes('INCUBATION') && !cellValue.includes('DROPPED OUT')) {
                  let tName = row[j].toString().trim();
                  if (tName.toUpperCase().includes('EXTENDED INCUBATION')) {
                    tName = tName.toUpperCase().replace('EXTENDED INCUBATION', 'INCUBATION').trim();
                  }
                  currentTeam = tName || 'INCUBATION';
                  currentStatusSection = null;
                  foundSection = true;
                  break;
                } else if (cellValue.includes('RESIGNED')) {
                  currentStatusSection = 'RESIGNED';
                  currentTeam = null;
                  foundSection = true;
                  break;
                } else if (cellValue.includes('TERMINATED')) {
                  currentStatusSection = 'TERMINATED';
                  currentTeam = null;
                  foundSection = true;
                  break;
                } else if (cellValue.includes('MATERNITY LEAVE')) {
                  currentStatusSection = 'MATERNITY LEAVE';
                  currentTeam = null;
                  foundSection = true;
                  break;
                } else if (cellValue.includes('AWOL')) {
                  currentStatusSection = 'AWOL';
                  currentTeam = null;
                  foundSection = true;
                  break;
                } else if (cellValue.includes('FAILED PRACTICAL')) {
                  currentStatusSection = 'FAILED PRACTICAL';
                  currentTeam = null;
                  foundSection = true;
                  break;
                } else if (cellValue.includes('DROPPED OUT INCUBATION') || cellValue.includes('DROPPED OUT')) {
                  currentStatusSection = 'DROPPED OUT INCUBATION';
                  currentTeam = null;
                  foundSection = true;
                  break;
                }
              }
            }
            if (foundSection) continue;

            // Check for unrecognized section headers (e.g. "MANAGEMENT")
            // If a row has exactly 1 non-empty cell and it's a string, it's likely a section header
            const nonEmptyCells = row.filter(c => c !== null && c !== undefined && c.toString().trim() !== '');
            if (nonEmptyCells.length === 1 && typeof nonEmptyCells[0] === 'string') {
              // Unrecognized section header, clear current sections so we don't process people under it
              currentTeam = null;
              currentStatusSection = null;
              continue;
            }

            // If we have a colMap, try to parse as employee data
            if (colMap && colMap['EMP CODE'] !== undefined) {
              const empCode = row[colMap['EMP CODE']]?.toString().trim();
              
              // If no empCode, or it's just the header string again, skip
              if (!empCode || empCode.toUpperCase().includes('EMP CODE') || empCode.toUpperCase().includes('EMPLOYEE CODE')) continue;

              // Only process employees belonging to a team or status section
              if (!currentTeam && !currentStatusSection) {
                skippedNoTeam++;
                continue;
              }

              let empName = colMap['EMPLOYEE NAME'] !== undefined ? row[colMap['EMPLOYEE NAME']]?.toString().trim() : '';
              
              // Robust fallback for employee name if the header was completely missing or merged
              if (!empName && colMap['EMP CODE'] !== undefined) {
                const empCodeIdx = colMap['EMP CODE'];
                // Look at the next 2 columns for a valid string that isn't a date or number
                for (let k = empCodeIdx + 1; k <= empCodeIdx + 2; k++) {
                  const val = row[k]?.toString().trim();
                  if (val && isNaN(Number(val)) && !val.match(/^[\d/-]+$/)) {
                    empName = val;
                    break;
                  }
                }
              }

              processedCount++;
              records.push({
                empCode,
                employeeName: empName || 'Unknown Name',
                startDate: colMap['START DATE'] !== undefined ? parseExcelDate(row[colMap['START DATE']]) : null,
                team: currentTeam,
                incubation: null,
                resigned: currentStatusSection === 'RESIGNED' ? 'Yes' : (colMap['RESIGNED EMPLOYEES'] !== undefined ? row[colMap['RESIGNED EMPLOYEES']]?.toString().trim() || null : null),
                awol: currentStatusSection === 'AWOL' ? 'Yes' : (colMap['AWOLEMPLOYEES'] !== undefined ? row[colMap['AWOLEMPLOYEES']]?.toString().trim() || null : null),
                terminated: currentStatusSection === 'TERMINATED' ? 'Yes' : (colMap['TERMINATED'] !== undefined ? row[colMap['TERMINATED']]?.toString().trim() || null : null),
                failedPractical: currentStatusSection === 'FAILED PRACTICAL' ? 'Yes' : (colMap['FAILED PRACTICAL\'S'] !== undefined ? row[colMap['FAILED PRACTICAL\'S']]?.toString().trim() || null : null),
                terminationDate: colMap['TERMINATION DATE'] !== undefined ? parseExcelDate(row[colMap['TERMINATION DATE']]) : null,
                maternityLeave: currentStatusSection === 'MATERNITY LEAVE' ? 'Yes' : (colMap['MATERNITY LEAVE'] !== undefined ? row[colMap['MATERNITY LEAVE']]?.toString().trim() || null : null),
                returnDate: colMap['RETURN DATE'] !== undefined ? parseExcelDate(row[colMap['RETURN DATE']]) : null,
                droppedOutIncubation: currentStatusSection === 'DROPPED OUT INCUBATION' ? 'Yes' : (colMap['DROPPED OUT INCUBATION'] !== undefined ? row[colMap['DROPPED OUT INCUBATION']]?.toString().trim() || null : null),
                branch: sheetName,
                month: sheetMonthYear.month,
                year: sheetMonthYear.year
              });
            }
          }
          debugInfo.push(`Sheet ${sheetName}: Found ${processedCount} valid records. Skipped ${skippedNoTeam} because they lacked a Team or Incubation value.`);
        });
        
        if (records.length === 0) {
          reject(new Error(`No valid records found. Debug info: ${debugInfo.join(' | ')}`));
          return;
        }

        resolve(records);
      } catch (error) {
        reject(error);
      }
    };
    reader.onerror = (error) => reject(error);
    reader.readAsArrayBuffer(file);
  });
}
