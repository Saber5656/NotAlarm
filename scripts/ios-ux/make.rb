require 'xcodeproj'
p=Xcodeproj::Project.new('Check.xcodeproj')
t=p.new_target(:ui_test_bundle,'Check',:ios,'16.4')
t.add_file_references([p.main_group.new_file('Check.swift')])
t.build_configurations.each do |config|
  s=config.build_settings
  s['SWIFT_VERSION']='5.0'
  s['GENERATE_INFOPLIST_FILE']='YES'
  s['PRODUCT_BUNDLE_IDENTIFIER']='app.alreadyup.local.uxchecks'
  s['TARGETED_DEVICE_FAMILY']='1,2'
end
p.save
scheme=Xcodeproj::XCScheme.new
scheme.add_build_target(t)
scheme.add_test_target(t)
scheme.save_as(p.path,'Check')
