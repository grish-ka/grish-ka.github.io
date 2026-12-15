# Configuration file for the Sphinx documentation builder.
#
# For the full list of built-in configuration values, see the documentation:
# https://www.sphinx-doc.org/en/master/usage/configuration.html

# -- Project information -----------------------------------------------------
# https://www.sphinx-doc.org/en/master/usage/configuration.html#project-information

project = 'grish-ka'
copyright = '2025, grish-ka'
author = 'grish-ka'

# -- General configuration ---------------------------------------------------
# https://www.sphinx-doc.org/en/master/usage/configuration.html#general-configuration

# -- General configuration ---------------------------------------------------
# https://www.sphinx-doc.org/en/master/usage/configuration.html#general-configuration

extensions = [
    "sphinx.ext.todo",
    "sphinxbetterblocks",
    "sphinx_design",
]
language = 'en'

templates_path = ['_templates']
# -- General configuration ---------------------------------------------------

# List of patterns, relative to source directory, that match files and
# directories to ignore when looking for source files.
exclude_patterns = [
    '_build', 
    'Thumbs.db', 
    '.DS_Store', 
    'venv',      # <-- ADD THIS
    '.venv',     # <-- AND THIS (just in case)
]

# -- Options for HTML output -------------------------------------------------
# https://www.sphinx-doc.org/en/master/usage/configuration.html#options-for-html-output

html_theme = 'furo' # You can change this to 'furo' if you have it installed alternatively you can use alabaster
html_static_path = ['_static']
# Release tracker for project pages (see _static/release-tracker.js)
html_css_files = ["release-tracker.css"]
html_js_files = [("release-tracker.js", {"defer": "defer"})]
