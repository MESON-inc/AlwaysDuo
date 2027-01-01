# The colors of the four parts of the test picture, as seen from the sofa (view.png of -snapshot)
param([string]$Path)
Add-Type -AssemblyName System.Drawing
$picture = New-Object System.Drawing.Bitmap $Path
$colors = foreach ($y in 0.3, 0.53) { foreach ($x in 0.28, 0.54) {
    $c = $picture.GetPixel([int]($picture.Width * $x), [int]($picture.Height * $y)); "[$($c.R),$($c.G),$($c.B)]" } }
"[" + ($colors -join ",") + "]"
