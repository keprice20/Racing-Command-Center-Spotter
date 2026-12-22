; Setup closes a running Spotter by itself, then installs without asking (same as Racing Command Center).
!macro customCheckAppRunning
  nsExec::Exec 'taskkill /F /IM "Spotter.exe"'
  Sleep 1000
!macroend
